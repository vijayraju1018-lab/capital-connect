import { Permission } from '../../auth/permissions';
import {
  AgentContext,
  AgentExecutionPlan,
  AgentExecutionResult,
  AgentExecutionStep,
  AgentOutput,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import { agentOutputValidationSchema } from '../contracts/master-ai.validators';
import { MasterAiAgentRegistry } from '../registry/agent-registry';
import { validateExecutionPlanDag } from './task-planner.service';

export interface PlanExecutionOptions {
  signal?: AbortSignal;
  maxRecursionDepth?: number;
  currentDepth?: number;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Execution cancelled'), { code: 'EXECUTION_CANCELLED' }));
      return;
    }

    const timer = setTimeout(() => {
      reject(
        Object.assign(new Error(`Agent step timed out after ${timeoutMs}ms`), {
          code: 'AGENT_STEP_TIMEOUT',
        }),
      );
    }, timeoutMs);

    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Execution cancelled'), { code: 'EXECUTION_CANCELLED' }));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    promise
      .then((value) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      });
  });
}

/**
 * Executes a validated AgentExecutionPlan DAG with:
 * - Parallel execution of independent ready steps
 * - Per-step timeout and controlled retries
 * - Overall plan duration budget
 * - Recursion depth guard
 * - Graceful partial-failure continuation
 */
export class PlanExecutorService {
  constructor(private readonly registry: MasterAiAgentRegistry) {}

  public async executePlan(
    plan: AgentExecutionPlan,
    context: AgentContext,
    query: string,
    options: PlanExecutionOptions = {},
  ): Promise<AgentExecutionResult[]> {
    const depth = options.currentDepth ?? 0;
    const maxDepth = options.maxRecursionDepth ?? 1;
    if (depth > maxDepth) {
      throw Object.assign(
        new Error('Recursive Master AI agent execution is blocked by safety policy'),
        { code: 'RECURSIVE_EXECUTION_BLOCKED' },
      );
    }

    validateExecutionPlanDag(plan.steps, plan.maxSteps);

    const planStartedAt = Date.now();
    const results = new Map<string, AgentExecutionResult>();
    const remaining = new Map<string, AgentExecutionStep>(
      plan.steps.map((s) => [s.stepId, s]),
    );
    const permSet = new Set<Permission>(context.permissions);

    while (remaining.size > 0) {
      const elapsed = Date.now() - planStartedAt;
      if (elapsed >= plan.maxDurationMs || options.signal?.aborted) {
        const nowIso = new Date().toISOString();
        for (const step of remaining.values()) {
          step.status = options.signal?.aborted ? 'CANCELLED' : 'TIMED_OUT';
          step.endedAt = nowIso;
          results.set(step.stepId, {
            stepId: step.stepId,
            agentId: step.agentId,
            agentName: this.registry.getAgent(step.agentId)?.agentName ?? step.agentId,
            capability: step.capability,
            status: step.status,
            attempts: 0,
            startedAt: nowIso,
            endedAt: nowIso,
            durationMs: 0,
            error: {
              code: options.signal?.aborted ? 'EXECUTION_CANCELLED' : 'PLAN_TIMEOUT_EXCEEDED',
              message: options.signal?.aborted
                ? 'Execution cancelled before step started.'
                : `Plan exceeded maximum duration (${plan.maxDurationMs}ms).`,
              retryable: false,
            },
          });
        }
        break;
      }

      const readySteps: AgentExecutionStep[] = [];
      for (const step of remaining.values()) {
        const depsDone = step.dependencies.every((depId) => results.has(depId));
        if (depsDone) {
          readySteps.push(step);
        }
      }

      if (readySteps.length === 0) {
        // Defensive guard against unexpected stalls
        break;
      }

      const layerResults = await Promise.all(
        readySteps.map((step) =>
          this.executeStep(step, plan, context, query, permSet, planStartedAt, options.signal),
        ),
      );

      for (const res of layerResults) {
        results.set(res.stepId, res);
        remaining.delete(res.stepId);
      }
    }

    return plan.steps
      .map((s) => results.get(s.stepId))
      .filter((r): r is AgentExecutionResult => Boolean(r));
  }

  private async executeStep(
    step: AgentExecutionStep,
    plan: AgentExecutionPlan,
    context: AgentContext,
    query: string,
    permSet: Set<Permission>,
    planStartedAt: number,
    signal?: AbortSignal,
  ): Promise<AgentExecutionResult> {
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();
    step.startedAt = startedAt;
    step.status = 'RUNNING';

    const missingPerm = step.requiredPermissions.find((p) => !permSet.has(p));
    if (missingPerm) {
      const endedAt = new Date().toISOString();
      step.status = 'UNAUTHORIZED';
      step.endedAt = endedAt;
      step.durationMs = Date.now() - startedMs;
      return {
        stepId: step.stepId,
        agentId: step.agentId,
        agentName: this.registry.getAgent(step.agentId)?.agentName ?? step.agentId,
        capability: step.capability,
        status: 'UNAUTHORIZED',
        attempts: 0,
        startedAt,
        endedAt,
        durationMs: step.durationMs,
        error: {
          code: 'UNAUTHORIZED_STEP',
          message: `Missing required permission "${missingPerm}"`,
          retryable: false,
        },
      };
    }

    const agent: RegisteredAgent | undefined = this.registry.getAgent(step.agentId);
    if (!agent) {
      const endedAt = new Date().toISOString();
      step.status = 'UNAVAILABLE';
      step.endedAt = endedAt;
      step.durationMs = Date.now() - startedMs;
      return {
        stepId: step.stepId,
        agentId: step.agentId,
        agentName: step.agentId,
        capability: step.capability,
        status: 'UNAVAILABLE',
        attempts: 0,
        startedAt,
        endedAt,
        durationMs: step.durationMs,
        error: {
          code: 'AGENT_NOT_REGISTERED',
          message: `Agent "${step.agentId}" is not registered.`,
          retryable: false,
        },
      };
    }

    if (!agent.supportedRoles.includes(context.authenticatedRole)) {
      const endedAt = new Date().toISOString();
      step.status = 'UNAUTHORIZED';
      step.endedAt = endedAt;
      step.durationMs = Date.now() - startedMs;
      return {
        stepId: step.stepId,
        agentId: agent.agentId,
        agentName: agent.agentName,
        capability: step.capability,
        status: 'UNAUTHORIZED',
        attempts: 0,
        startedAt,
        endedAt,
        durationMs: step.durationMs,
        error: {
          code: 'ROLE_NOT_SUPPORTED_BY_AGENT',
          message: `Role "${context.authenticatedRole}" is not permitted to invoke ${agent.agentName}.`,
          retryable: false,
        },
      };
    }

    const maxAttempts = Math.max(1, Math.min(3, step.retryLimit + 1));
    let attempts = 0;
    let lastError: { code: string; message: string; retryable: boolean } | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      const remainingBudget = Math.max(50, plan.maxDurationMs - (Date.now() - planStartedAt));
      const effectiveTimeout = Math.min(step.timeout, remainingBudget);

      try {
        const output: AgentOutput = await withTimeout(
          agent.execute({
            requestId: plan.requestId,
            intent: plan.intent,
            capability: step.capability,
            query,
            context,
            parameters: step.input,
            signal,
          }),
          effectiveTimeout,
          signal,
        );

        const validated = agentOutputValidationSchema.safeParse(output);
        if (!validated.success) {
          throw Object.assign(
            new Error('Agent returned an invalid output structure'),
            { code: 'INVALID_AGENT_OUTPUT', retryable: false },
          );
        }

        const endedAt = new Date().toISOString();
        const durationMs = Date.now() - startedMs;
        step.attempts = attempts;
        step.status = output.status;
        step.endedAt = endedAt;
        step.durationMs = durationMs;
        step.error = output.error;

        return {
          stepId: step.stepId,
          agentId: agent.agentId,
          agentName: agent.agentName,
          capability: step.capability,
          status: output.status,
          attempts,
          startedAt,
          endedAt,
          durationMs,
          output,
          error: output.error,
        };
      } catch (err) {
        const errObj = err as { code?: string; message?: string; retryable?: boolean };
        const code = errObj?.code ?? 'AGENT_EXECUTION_ERROR';
        const message = err instanceof Error ? err.message : 'Agent execution failed';
        const retryable = Boolean(errObj?.retryable) && code !== 'AGENT_STEP_TIMEOUT' && code !== 'EXECUTION_CANCELLED';
        lastError = { code, message, retryable };

        if (code === 'AGENT_STEP_TIMEOUT' || code === 'EXECUTION_CANCELLED' || !retryable) {
          break;
        }
      }
    }

    const endedAt = new Date().toISOString();
    const durationMs = Date.now() - startedMs;
    const finalStatus =
      lastError?.code === 'AGENT_STEP_TIMEOUT'
        ? 'TIMED_OUT'
        : lastError?.code === 'EXECUTION_CANCELLED'
          ? 'CANCELLED'
          : 'FAILED';

    step.attempts = attempts;
    step.status = finalStatus;
    step.endedAt = endedAt;
    step.durationMs = durationMs;
    step.error = lastError;

    return {
      stepId: step.stepId,
      agentId: agent.agentId,
      agentName: agent.agentName,
      capability: step.capability,
      status: finalStatus,
      attempts,
      startedAt,
      endedAt,
      durationMs,
      error: lastError,
    };
  }
}

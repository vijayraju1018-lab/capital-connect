# LBI AI Proposed File Structure

**Phase:** 1 - Architecture design only

No files should be created under application directories until implementation approval.

The existing `capital-connect-investor/app/main.py` must remain the entrypoint. The following is a proposed post-approval layout, not a current inventory:

```text
capital-connect-investor/
  requirements.txt
  app/
    main.py                         # existing; preserve routes/middleware
    api/
      ai_routes.py                 # future private AI endpoints
    schemas/
      ai_contracts.py
      task_contracts.py
      citation_contracts.py
    orchestration/
      orchestrator.py
      intent_detector.py
      assistant_router.py
      task_planner.py
    engines/
      chatbot_engine.py
      investor_agent_engine.py
    context/
      context_manager.py
      memory_manager.py
    permissions/
      permission_validator.py
      internal_identity.py
    tools/
      tool_registry.py
      tool_contracts.py
      core_data_tools.py
      business_owner_tools.py
    providers/
      provider_protocol.py
      openai_compatible_adapter.py
      grok_compatible_adapter.py
      local_model_adapter.py
      provider_factory.py
    validation/
      response_validator.py
      source_validator.py
    observability/
      audit_logger.py
      error_handler.py
    tests/
      test_ai_routes.py
      test_orchestrator.py
      test_permissions.py
      test_tools.py
      test_provider_adapters.py
      test_memory_isolation.py
      test_response_validation.py
```

Provider and tool files must be removed or omitted if equivalent approved implementations already exist. The structure must be reconciled against the actual canonical repository layout before creation.

The existing standalone `Investor validation` artifact must not be moved or imported into Python.

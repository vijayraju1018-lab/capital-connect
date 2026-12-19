import { Router } from 'express';
import { getDependenciesHealth, getHealth, getReadiness } from './health.controller';

const healthRouter = Router();

healthRouter.get('/', getHealth);
healthRouter.get('/ready', getReadiness);
healthRouter.get('/dependencies', getDependenciesHealth);

export { healthRouter };

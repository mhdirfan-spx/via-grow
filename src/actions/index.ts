import { tenantActions } from './tenants';
import { memberActions } from './members';
import { branchActions } from './branches';
import { transactionActions } from './transactions';
import { capitalActions } from './capital';
import { distributionActions } from './distributions';

export const server = {
  ...tenantActions,
  ...memberActions,
  ...branchActions,
  ...transactionActions,
  ...capitalActions,
  ...distributionActions,
};

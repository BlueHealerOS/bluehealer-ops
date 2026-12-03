import { CRM_LISTS } from '../crm/schema.ts';
import { LISTS, type ListDef } from './lists.ts';

/** Every list the app provisions. The CRM lists come first because Tasks and Programs look them up. */
export const ALL_LISTS: ListDef[] = [...CRM_LISTS, ...LISTS];

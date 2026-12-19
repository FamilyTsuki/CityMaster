import { EDIT_HISTORY_FILE, EDIT_PROPOSALS_FILE } from '../config/paths.js';
import { RecordStore } from '../utils/recordStore.js';

export const EditProposals = new RecordStore({
  table: 'edit_proposals',
  file: EDIT_PROPOSALS_FILE,
  jsonColumns: ['payload', 'before_state'],
});

export const EditHistory = new RecordStore({
  table: 'edit_history',
  file: EDIT_HISTORY_FILE,
  jsonColumns: ['payload', 'before_state', 'after_state'],
});

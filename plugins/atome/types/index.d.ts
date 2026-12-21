/** What the band shows: the Atome record the session works on, and its run. */
export type WorkOn = {
  /** The record's page in Atome. */
  link: string;
  /** Its title, when the read gave one. */
  title: string | null;
  /** Its id, to follow its status when the session updates it. */
  recordId: string | null;
  /** Its status as stored (`todo`, `in_progress`…), when it has one. */
  status: string | null;
  /** The agent-board run `check_in` opened for it. */
  runId: string | null;
  /** That run on the member's board (`check_in`'s `run_url`). */
  runUrl: string | null;
  /** Results left on it this session (`check_in` contributions). */
  left: number;
};

declare module 'claude-code' {
  interface PluginState {
    'atome': {
      workOn: WorkOn | null;
      isHidden: boolean;
      /** This session called check_in: no reminder. */
      hasCheckedIn: boolean;
      /** The check-in reminder was given once this session. */
      wasReminded: boolean;
      /** The run and session whose ids Atome has: they are sent once. */
      sessionSentFor: string | null;
    };
  }
}

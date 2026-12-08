export type LeaderboardEntry = {
  username: string;
  accuracy: number;
  pctA: number;
  pctB: number;
  rank: string;
};

export type InitResponse = {
  type: 'init';
  postId: string;
  username: string;
  dateKey: string;
  dayNumber: number;
  streak: number;
  bestToday: LeaderboardEntry | null;
  leaderboard: LeaderboardEntry[];
  totalPlayersToday: number;
};

export type SubmitScoreRequest = {
  accuracy: number;
  pctA: number;
  pctB: number;
  rank: string;
};

export type SubmitScoreResponse = {
  type: 'score';
  streak: number;
  bestToday: LeaderboardEntry;
  leaderboard: LeaderboardEntry[];
  totalPlayersToday: number;
};

export type ShareCommentRequest = {
  accuracy: number;
  pctA: number;
  pctB: number;
  rank: string;
  attemptsUsed: number;
  streak: number;
  dayNumber: number;
};

export type ShareCommentResponse = {
  type: 'share';
  ok: boolean;
  commentText: string;
};

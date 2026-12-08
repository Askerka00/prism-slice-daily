import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  InitResponse,
  LeaderboardEntry,
  ShareCommentRequest,
  ShareCommentResponse,
  SubmitScoreRequest,
  SubmitScoreResponse,
} from '../../shared/api';
import { getTodayMeta } from '../../shared/geometry';

type ErrorResponse = {
  status: 'error';
  message: string;
};

export const api = new Hono();

async function getDailyBoard(dateKey: string): Promise<LeaderboardEntry[]> {
  const raw = await redis.get(`prism:lb:${dateKey}`);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as LeaderboardEntry[];
  } catch {
    return [];
  }
}

async function saveDailyBoard(dateKey: string, board: LeaderboardEntry[]): Promise<void> {
  await redis.set(`prism:lb:${dateKey}`, JSON.stringify(board.slice(0, 50)));
}

api.get('/init', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is missing' }, 400);
  }

  try {
    const { dateKey, dayNumber } = getTodayMeta();
    const [usernameRaw, board] = await Promise.all([
      reddit.getCurrentUsername(),
      getDailyBoard(dateKey),
    ]);
    const username = usernameRaw ?? 'anonymous';

    const streakRaw = await redis.get(`prism:streak:${username}`);
    const streak = streakRaw ? parseInt(streakRaw, 10) || 0 : 0;
    const bestToday = board.find((e) => e.username === username) ?? null;

    return c.json<InitResponse>({
      type: 'init',
      postId,
      username,
      dateKey,
      dayNumber,
      streak,
      bestToday,
      leaderboard: board.slice(0, 10),
      totalPlayersToday: board.length,
    });
  } catch (error) {
    console.error('Init error:', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Failed to initialize' }, 500);
  }
});

api.post('/score', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is missing' }, 400);
  }

  try {
    const body = (await c.req.json()) as SubmitScoreRequest;
    const { dateKey } = getTodayMeta();
    const username = (await reddit.getCurrentUsername()) ?? 'anonymous';

    const board = await getDailyBoard(dateKey);
    const existingIdx = board.findIndex((e) => e.username === username);

    const candidate: LeaderboardEntry = {
      username,
      accuracy: body.accuracy,
      pctA: body.pctA,
      pctB: body.pctB,
      rank: body.rank,
    };

    let bestToday = candidate;
    if (existingIdx >= 0) {
      const prev = board[existingIdx]!;
      if (candidate.accuracy > prev.accuracy) {
        board[existingIdx] = candidate;
      } else {
        bestToday = prev;
      }
    } else {
      board.push(candidate);
    }

    board.sort((a, b) => b.accuracy - a.accuracy);
    await saveDailyBoard(dateKey, board);

    // Update streak once per dateKey
    const lastDayKey = `prism:lastday:${username}`;
    const streakKey = `prism:streak:${username}`;
    const [lastDay, streakRaw] = await Promise.all([
      redis.get(lastDayKey),
      redis.get(streakKey),
    ]);

    let streak = streakRaw ? parseInt(streakRaw, 10) || 0 : 0;
    if (lastDay !== dateKey) {
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      streak = lastDay === yesterday ? streak + 1 : 1;
      await Promise.all([redis.set(lastDayKey, dateKey), redis.set(streakKey, String(streak))]);
    }

    return c.json<SubmitScoreResponse>({
      type: 'score',
      streak,
      bestToday,
      leaderboard: board.slice(0, 10),
      totalPlayersToday: board.length,
    });
  } catch (error) {
    console.error('Score error:', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Failed to save score' }, 500);
  }
});

api.post('/share', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ErrorResponse>({ status: 'error', message: 'postId is missing' }, 400);
  }

  try {
    const body = (await c.req.json()) as ShareCommentRequest;
    const username = (await reddit.getCurrentUsername()) ?? 'redditor';

    const stars =
      body.rank === 'S'
        ? '🟨🟨🟨🟨🟨'
        : body.rank === 'A'
          ? '🟦🟦🟦🟦⬜'
          : body.rank === 'B'
            ? '🟩🟩🟩⬜⬜'
            : '🟧🟧⬜⬜⬜';

    const commentText =
      `u/${username} — **PRISM SLICE Day #${body.dayNumber}**\n\n` +
      `✂️ Split: **${body.pctA.toFixed(1)}% | ${body.pctB.toFixed(1)}%** · Accuracy: **${body.accuracy.toFixed(1)}% (${body.rank}-Rank)**\n\n` +
      `${stars} · Attempt ${body.attemptsUsed}/3 · Streak: ${body.streak}🔥`;

    await reddit.submitComment({
      id: postId,
      text: commentText,
    });

    return c.json<ShareCommentResponse>({
      type: 'share',
      ok: true,
      commentText,
    });
  } catch (error) {
    console.error('Share comment error:', error);
    return c.json<ErrorResponse>({ status: 'error', message: 'Could not post comment' }, 500);
  }
});

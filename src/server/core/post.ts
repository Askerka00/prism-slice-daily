import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: 'PRISM SLICE — Daily Balance Cut Challenge',
  });
};

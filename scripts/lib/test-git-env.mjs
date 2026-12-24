// Shared by the tests that create temp git repos (never installed: see installableScripts). With auto maintenance on,
// each commit may start a detached `git maintenance` that writes into the repo while the test's cleanup removes it
// (ENOTEMPTY). Importing this module turns both off for every git the test process spawns, and gives it an identity:
// a CI runner has none, and there every commit without one fails.
export const TEST_GIT_ENV = {
  GIT_CONFIG_COUNT: '4',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
  GIT_CONFIG_KEY_2: 'user.name',
  GIT_CONFIG_VALUE_2: 'test',
  GIT_CONFIG_KEY_3: 'user.email',
  GIT_CONFIG_VALUE_3: 'test@example.com',
}

export function quietGit(env = process.env) {
  return Object.assign(env, TEST_GIT_ENV)
}

quietGit()

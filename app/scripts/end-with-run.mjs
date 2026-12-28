// Loaded into each node process of a test run (test-run.mjs): it ends when the run is gone.
const run = Number(process.env.DEVBOARD_TEST_RUN)
if (run && run !== process.pid)
  setInterval(() => {
    try {
      process.kill(run, 0)
    } catch (err) {
      if (err.code === 'ESRCH') process.kill(process.pid, 'SIGKILL')
    }
  }, 500).unref()

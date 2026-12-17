# Node 24.15.0 exit deadlock: platform shutdown joins a Maglev worker waiting for a GC

Issue #1297. This was captured on Linux x64 with Node v24.15.0, the pinned runtime. Three full server-core suites ran at once (`node --test --test-force-exit --test-timeout=120000 --test-concurrency=6 test/*.test.mjs`), each under `timeout 240`. `gdb` was attached to a `test/bot-sources.test.mjs` process that was still alive after 90 s.

```
Thread 3 "V8Worker"
  absl::CondVar::WaitCommon
  LocalHeap::ExecuteWhileParked<CollectionBarrier::AwaitCollectionBackground>
  CollectionBarrier::AwaitCollectionBackground(LocalHeap*)
  HeapAllocator::AllocateRawWithRetryOrFailSlowPath
  LocalFactory::AllocateRaw
  FactoryBase<LocalFactory>::NewProtectedFixedArray
  DeoptimizationData::New
  maglev::MaglevCodeGenerator::GenerateDeoptimizationData
  maglev::MaglevCodeGenerator::BuildCodeObject
  maglev::MaglevCompiler::Compile
  maglev::MaglevConcurrentDispatcher::JobTask::Run
  node::PlatformWorkerThread

Thread 2 "SignalInspector"
  uv_sem_wait(start_io_thread_semaphore)

Thread 1 "MainThread"
  uv_thread_join
  node::WorkerThreadsTaskRunner::Shutdown()
  node::NodePlatform::Shutdown()
  node::DefaultProcessExitHandlerInternal(Environment*, ExitCode)
  node::Environment::Exit(ExitCode)
  <JIT frames: process.exit from the test runner>
```

The kernel showed every thread in `futex_wait_queue`. That matches the CI job log of PR #1296 (job 149967): `MainThread`, `V8Worker` and `SignalInspector` all in `futex_do_wait`, 0% CPU, and no diagnostic report.

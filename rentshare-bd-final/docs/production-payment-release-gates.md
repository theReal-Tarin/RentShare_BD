# Payment release gates

This document supersedes the initial installer notes. See [the implementation report](production-release/IMPLEMENTATION_REPORT.md), [test results](production-release/TEST_RESULTS.md) and [release checklist](production-release/DEPLOYMENT_GUIDE.md).

**Live collection is blocked.** The release contains no authorized bKash worker. No runtime flag can open the provider gate. Keep checkout, credential intake, historical billing and write permissions closed on any real-user deployment. Never import test fixtures as real evidence or treat a confirmed invoice as payment.

import json
import os
from pathlib import Path
import re
import pytest
import time

results = []
started = time.perf_counter()
collected = None

def pytest_collection_finish(session):
    global collected
    collected = time.perf_counter()

@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()
    if report.when != "call" and report.passed:
        return
    marker = re.search(r"\[TC:([^\]]+)\]", item.nodeid)
    results.append(dict(
        testCaseId=marker.group(1) if marker else None,
        path=str(item.path.relative_to("/work")),
        status=report.outcome,
        message=report.longreprtext[-2000:] if report.failed else "",
        assertion=bool(report.when == "call" and call.excinfo and
                       call.excinfo.errisinstance(AssertionError) and
                       Path(call.excinfo.traceback[-1].path).resolve() in (item.path.resolve(), Path("/br-reporters/br_expect.py"))),
    ))

def pytest_sessionfinish(session, exitstatus):
    nonce = os.environ["BR_RUN_NONCE"]
    with open(f"/work/.br-results-{nonce}.json", "x") as output:
        json.dump(dict(version=1, nonce=nonce, results=results, timings=dict(collectionMs=(collected-started)*1000 if collected else None, testExecutionMs=(time.perf_counter()-collected)*1000 if collected else None)), output)

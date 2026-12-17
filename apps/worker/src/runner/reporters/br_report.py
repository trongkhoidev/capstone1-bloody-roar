from json import dumps as _dumps
import os
from os import write as _write
from pathlib import Path
import re
import pytest
import br_expect
import time

def _take_nonce():
    try:
        return os.read(3, 64).decode().strip()
    except OSError:
        return ""
    finally:
        try:
            os.close(3)
        except OSError:
            pass

def _install():
    nonce = _take_nonce()
    results = []
    state = dict(started=time.perf_counter(), collected=None)

    def progress(nodeid, status, **details):
        marker = re.search(r"\[TC:([^\]]+)\]", nodeid)
        if marker:
            event = dict(nonce=nonce, path=nodeid.split("::")[0], testCaseId=marker.group(1), status=status, **details)
            _write(4, ("case " + _dumps(event) + "\n").encode())

    def pytest_runtest_logstart(nodeid, location):
        state["case_start"] = time.perf_counter()
        state["offset"] = len(results)
        progress(nodeid, "running")

    def pytest_runtest_logfinish(nodeid, location):
        reports = results[state["offset"]:]
        if reports:
            report = reports[-1]
            progress(nodeid, report["status"], message=report["message"], durationMs=(time.perf_counter()-state["case_start"])*1000)

    def pytest_collection_finish(session):
        state["collected"] = time.perf_counter()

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
        collected, started = state["collected"], state["started"]
        body = _dumps(dict(version=1, nonce=nonce, results=results, timings=dict(collectionMs=(collected-started)*1000 if collected else None, testExecutionMs=(time.perf_counter()-collected)*1000 if collected else None))) + "\n"
        data = body.encode()
        while data:
            data = data[_write(4, data):]

    return pytest_runtest_logstart, pytest_runtest_logfinish, pytest_collection_finish, pytest_runtest_makereport, pytest_sessionfinish

pytest_runtest_logstart, pytest_runtest_logfinish, pytest_collection_finish, pytest_runtest_makereport, pytest_sessionfinish = _install()

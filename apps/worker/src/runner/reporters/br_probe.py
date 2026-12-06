import json
import math
import os

async def measure(call):
    nodes = 0
    def bounded(value, depth):
        nonlocal nodes
        nodes += 1
        if depth > 8 or nodes > 128:
            raise ValueError()
        kind = type(value)
        if value is None or kind is bool or (kind is int and value.bit_length() <= 1500):
            return
        if kind is float and math.isfinite(value):
            return
        if kind is str and len(value) <= 500:
            return
        if kind in (tuple, list, dict) and len(value) <= 128:
            for item in value:
                bounded(item, depth + 1)
                if kind is dict:
                    bounded(value[item], depth + 1)
            return
        raise ValueError()
    try:
        value = await call()
        try:
            bounded(value, 0)
            actual = repr(value)
            result = {"actual": actual} if len(actual) <= 500 else {"error": "VALUE_UNSUPPORTED"}
        except (ValueError, RecursionError):
            result = {"error": "VALUE_UNSUPPORTED"}
    except Exception:
        result = {"error": "EXCEPTION"}
    nonce = os.environ["BR_RUN_NONCE"]
    with open(f"/work/.br-probe-{nonce}.json", "x") as output:
        json.dump(dict(nonce=nonce, **result), output)

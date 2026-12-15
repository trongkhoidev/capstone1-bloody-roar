from json import dumps as _dumps

def _canon(value, path):
    kind = type(value)
    if value is None:
        return ["z"]
    if kind is bool:
        return ["b", value]
    if kind is int:
        return ["i", str(value)]
    if kind is float:
        return ["f", repr(value)]
    if kind is str:
        return ["s", value]
    if kind is list or kind is tuple:
        return ["l" if kind is list else "t"] + [_canon(item, f"{path}[{index}]") for index, item in enumerate(value)]
    if kind is dict:
        pairs = [(_canon(key, path + ".key"), _canon(item, f"{path}[{key!r}]")) for key, item in value.items()]
        return ["d"] + sorted(([key, item] for key, item in pairs), key=lambda pair: _dumps(pair[0]))
    raise AssertionError(f"Unsupported value type {kind.__name__} at {path or 'result'}")

def br_expect(actual, expected):
    left = _dumps(_canon(actual, ""))
    right = _dumps(_canon(expected, ""))
    if left != right:
        raise AssertionError(f"assert {actual!r} == {expected!r}")

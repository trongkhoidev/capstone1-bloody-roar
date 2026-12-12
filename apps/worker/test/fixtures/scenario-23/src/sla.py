from datetime import datetime, time, timedelta

OPEN = time(9)
LUNCH_START = time(12)
LUNCH_END = time(13)
CLOSE = time(17)


def _next_day(moment):
    return datetime.combine(moment.date() + timedelta(days=1), OPEN)


def _roll_forward(moment, holidays):
    while True:
        if moment.weekday() >= 5 or moment.date() in holidays:
            moment = _next_day(moment)
            continue
        current = moment.time()
        if current < OPEN:
            return datetime.combine(moment.date(), OPEN)
        if LUNCH_START <= current < LUNCH_END:
            return datetime.combine(moment.date(), LUNCH_END)
        if current >= CLOSE:
            moment = _next_day(moment)
            continue
        return moment


def add_business_minutes(start, minutes, holidays=frozenset()):
    if minutes < 0:
        raise ValueError("minutes must be >= 0")
    current = _roll_forward(start, holidays)
    remaining = minutes
    while remaining:
        end = LUNCH_START if current.time() < LUNCH_START else CLOSE
        block_end = datetime.combine(current.date(), end)
        available = int((block_end - current).total_seconds() // 60)
        if remaining < available:
            return current + timedelta(minutes=remaining)
        remaining -= available
        current = _roll_forward(block_end, holidays)
    return current

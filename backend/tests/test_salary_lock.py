from datetime import datetime, timedelta, timezone

import pytest

from where_my_buck_go.services.salary_lock import (
    BLOCK_WINDOW,
    MAX_FAILURES,
    UNLOCK_WINDOW,
    InvalidPinError,
    PinBlockedError,
    SalaryLockService,
    SalaryPinState,
)


class MemoryLockStore:
    def __init__(self) -> None:
        self.pin_hash: str | None = None
        self.unlocked_until: datetime | None = None
        self.failures = 0
        self.blocked_until: datetime | None = None

    def pin_state(self, owner: str) -> SalaryPinState:
        return SalaryPinState(self.pin_hash, self.unlocked_until, self.blocked_until)

    def save_pin(self, owner: str, pin_hash: str) -> None:
        self.pin_hash, self.failures, self.blocked_until = pin_hash, 0, None

    def set_unlocked_until(self, owner: str, until: datetime | None) -> None:
        self.unlocked_until = until

    def record_failure(self, owner: str, now: datetime, max_failures: int, block_until: datetime) -> None:
        self.failures += 1
        self.unlocked_until = None
        if self.failures >= max_failures:
            self.failures, self.blocked_until = 0, block_until

    def clear_failures(self, owner: str) -> None:
        self.failures, self.blocked_until = 0, None


class Clock:
    def __init__(self) -> None:
        self.now = datetime(2026, 12, 8, 9, 0, tzinfo=timezone.utc)

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def lock() -> tuple[SalaryLockService, MemoryLockStore, Clock]:
    store, clock = MemoryLockStore(), Clock()
    return SalaryLockService(store, clock=clock), store, clock


def test_pin_is_hashed_and_unlock_window_expires(lock: tuple[SalaryLockService, MemoryLockStore, Clock]) -> None:
    service, store, clock = lock
    assert service.status("u").pin_set is False
    service.set_pin("u", "246810")
    assert store.pin_hash is not None and "246810" not in store.pin_hash
    until = service.unlock("u", "246810")
    assert until == clock.now + UNLOCK_WINDOW
    assert service.status("u").unlocked_until == until
    clock.now += UNLOCK_WINDOW + timedelta(seconds=1)
    assert service.status("u").unlocked_until is None


@pytest.mark.parametrize("pin", ["12345", "1234567", "12a456", 123456, None, " 123456"])
def test_pin_must_be_six_digits(lock: tuple[SalaryLockService, MemoryLockStore, Clock], pin: object) -> None:
    service, _, _ = lock
    with pytest.raises(InvalidPinError):
        service.set_pin("u", pin)


def test_changing_pin_needs_current_pin(lock: tuple[SalaryLockService, MemoryLockStore, Clock]) -> None:
    service, _, _ = lock
    service.set_pin("u", "246810")
    service.unlock("u", "246810")
    with pytest.raises(InvalidPinError):
        service.set_pin("u", "135790", "000000")
    service.set_pin("u", "135790", "246810")
    assert service.status("u").unlocked_until is None
    with pytest.raises(InvalidPinError):
        service.unlock("u", "246810")
    service.unlock("u", "135790")


def test_wrong_pins_block_attempts_then_recover(lock: tuple[SalaryLockService, MemoryLockStore, Clock]) -> None:
    service, store, clock = lock
    service.set_pin("u", "246810")
    for _ in range(MAX_FAILURES):
        with pytest.raises(InvalidPinError):
            service.unlock("u", "000000")
    with pytest.raises(PinBlockedError):
        service.unlock("u", "246810")
    clock.now += BLOCK_WINDOW + timedelta(seconds=1)
    service.unlock("u", "246810")
    assert store.failures == 0 and store.blocked_until is None


def test_lock_closes_the_window(lock: tuple[SalaryLockService, MemoryLockStore, Clock]) -> None:
    service, _, _ = lock
    service.set_pin("u", "246810")
    service.unlock("u", "246810")
    service.lock("u")
    assert service.status("u").unlocked_until is None

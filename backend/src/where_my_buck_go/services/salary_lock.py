"""Salary entries stay hidden until the owner unlocks them with a 6-digit PIN they chose.

Only an argon2 hash of the PIN is stored. A correct PIN opens a short unlock window;
repeated wrong PINs block further attempts for a while.
"""

import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerifyMismatchError

from where_my_buck_go.domain.auth import utc_now

UNLOCK_WINDOW = timedelta(minutes=15)
MAX_FAILURES = 5
BLOCK_WINDOW = timedelta(minutes=15)
_PIN_PATTERN = re.compile(r"\d{6}")


@dataclass(frozen=True)
class SalaryPinState:
    pin_hash: str | None
    unlocked_until: datetime | None
    blocked_until: datetime | None


@dataclass(frozen=True)
class SalaryLockStatus:
    pin_set: bool
    unlocked_until: datetime | None


class SalaryLockStore(Protocol):
    def pin_state(self, owner: str) -> SalaryPinState: ...
    def save_pin(self, owner: str, pin_hash: str) -> None: ...
    def set_unlocked_until(self, owner: str, until: datetime | None) -> None: ...
    def record_failure(self, owner: str, now: datetime, max_failures: int, block_until: datetime) -> None: ...
    def clear_failures(self, owner: str) -> None: ...


class InvalidPinError(ValueError):
    """The PIN is not six digits, or the current PIN did not match."""


class PinBlockedError(Exception):
    def __init__(self, blocked_until: datetime) -> None:
        super().__init__("Too many wrong PINs")
        self.blocked_until = blocked_until


def valid_pin(pin: object) -> bool:
    return isinstance(pin, str) and _PIN_PATTERN.fullmatch(pin) is not None


class SalaryLockService:
    def __init__(self, store: SalaryLockStore, *, clock: Callable[[], datetime] = utc_now) -> None:
        self.store = store
        self.clock = clock
        self.hasher = PasswordHasher(type=Type.ID)

    def status(self, owner: str) -> SalaryLockStatus:
        state = self.store.pin_state(owner)
        now = self.clock()
        unlocked = state.unlocked_until if state.unlocked_until and state.unlocked_until > now else None
        return SalaryLockStatus(pin_set=state.pin_hash is not None, unlocked_until=unlocked)

    def set_pin(self, owner: str, pin: object, current_pin: object = None) -> None:
        """Create the PIN, or replace it after the current PIN checks out."""
        if not valid_pin(pin):
            raise InvalidPinError("PIN must be exactly 6 digits")
        state = self.store.pin_state(owner)
        if state.pin_hash is not None:
            self._verify(owner, state, current_pin)
        self.store.save_pin(owner, self.hasher.hash(str(pin)))
        self.store.set_unlocked_until(owner, None)

    def unlock(self, owner: str, pin: object) -> datetime:
        state = self.store.pin_state(owner)
        if state.pin_hash is None:
            raise InvalidPinError("Set a salary PIN first")
        self._verify(owner, state, pin)
        until = self.clock() + UNLOCK_WINDOW
        self.store.set_unlocked_until(owner, until)
        return until

    def lock(self, owner: str) -> None:
        self.store.set_unlocked_until(owner, None)

    def _verify(self, owner: str, state: SalaryPinState, pin: object) -> None:
        now = self.clock()
        if state.blocked_until is not None and state.blocked_until > now:
            raise PinBlockedError(state.blocked_until)
        assert state.pin_hash is not None
        try:
            if valid_pin(pin) and self.hasher.verify(state.pin_hash, str(pin)):
                self.store.clear_failures(owner)
                return
        except (VerifyMismatchError, InvalidHashError):
            pass
        self.store.record_failure(owner, now, MAX_FAILURES, now + BLOCK_WINDOW)
        raise InvalidPinError("Wrong PIN")

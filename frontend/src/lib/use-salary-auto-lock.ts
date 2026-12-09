"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth-context";

/**
 * Salary is only unlocked for a quick look or a single entry: lock it again as soon as the
 * user leaves the page that unlocked it or the browser tab goes hidden.
 */
export function useSalaryAutoLock(): void {
    const { salaryUnlocked, lockSalary } = useAuth();
    const unlockedRef = useRef(salaryUnlocked);

    useEffect(() => {
        unlockedRef.current = salaryUnlocked;
    }, [salaryUnlocked]);

    useEffect(() => {
        function lockIfOpen() {
            if (!unlockedRef.current) return;
            unlockedRef.current = false;
            void lockSalary().catch(() => undefined);
        }
        function handleVisibility() {
            if (document.visibilityState === "hidden") lockIfOpen();
        }
        document.addEventListener("visibilitychange", handleVisibility);
        return () => {
            document.removeEventListener("visibilitychange", handleVisibility);
            lockIfOpen();
        };
    }, [lockSalary]);
}

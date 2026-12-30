# ISS-0096 — e-mailed passwords had only four random digits

Severity: Medium · Status: Fixed
Affects: agent and staff activation, and a password reset by the agent or customer support
Where: `src/server/modules/user/user.controller.ts`

## What was wrong

The password was `@Pass` and four digits, about 9,000 possibilities, and nothing makes the person change it. The staff accounts of ISS-0073 are made the same way, and they reach customer data and money. The legacy app does the same.

## Fix

Ten random digits.

## Left

The password is still sent by e-mail and is not forced to be changed at the first sign-in.

## How it was found

While trying the new Administration screen.

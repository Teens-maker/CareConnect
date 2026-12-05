# CareConnect

**Private family care coordination—shared schedules, shift rosters, and handoff clarity without the WhatsApp chaos.**

## Problem
Families caring for aging relatives, children, or dependents with chronic conditions rely on scattered WhatsApp threads, sticky notes, and verbal check-ins. Critical updates—missed medications, doctor visit notes, or shift swaps—get buried, causing burnout and gaps in care.

## Core MVP Scope
CareConnect is strictly focused on **intra-family coordination** (no third-party caregiver marketplace):
- **Private Care Circles:** Invite-only family workspaces with role permissions (Primary Coordinator, Family Member, Viewer).
- **Shared Responsibility Roster:** Assign recurring or one-off care shifts, errands, and appointments with clear ownership.
- **Medication & Care Checklists:** Real-time completion logs so everyone sees what has been done today.
- **Shift Handoff Notes:** Structured status updates when care responsibilities pass from one family member to another.

## Tech Stack
- **Mobile Client:** React Native (Expo), TypeScript, Expo Router, Tailwind CSS (NativeWind)
- **Backend API:** Python, FastAPI, PostgreSQL / SQLite (local dev)
- **Auth & Notifications:** JWT Authentication, Expo Push Notifications

## Repository Structure
```text
careconnect/
├── mobile/      # Expo + TypeScript mobile app
├── backend/     # FastAPI REST API & database models
└── docs/        # Architecture diagrams, ERD, and MVP specs

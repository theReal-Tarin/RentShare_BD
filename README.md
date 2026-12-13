# RentShare BD

A full-stack rental, roommate matching, household
management and home services platform designed
for Bangladesh.

![Next.js](https://img.shields.io/badge/Next.js-16-black)
![React](https://img.shields.io/badge/React-19-blue)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![Firebase](https://img.shields.io/badge/Firebase-Firestore-orange)
![Deployment](https://img.shields.io/badge/Deployment-Vercel-black)

## Live Website

https://rentshare-bd-kappa.vercel.app

## Project Overview

RentShare BD connects tenants, landlords and service
providers through a centralized digital platform.
It simplifies property discovery, roommate matching,
rental agreements, household expense management,
communication and access to home services.

## Key Features

- Role-based dashboards
- Property listing and rental marketplace
- Roommate matching
- Private messaging
- Rental agreement management
- Household expense tracking
- Weekly meal-rate calculation
- Home services marketplace
- Service hiring and management
- Google authentication
- NID submission and administrative review
- Service provider verification
- Invoice and financial record management
- Merchant payment configuration interface
- AI-powered assistance
- Administrative moderation
- Responsive user interface

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS, CSS |
| Backend | Next.js Route Handlers, Node.js |
| Database | Firebase Cloud Firestore |
| Authentication | Firebase Authentication |
| Media Management | Cloudinary |
| AI Integration | Groq |
| Deployment | Vercel |
| Version Control | Git and GitHub |

## Team Members and Contributions

| Member | Responsibility | Contribution |
|---|---|---|
| MD. Shoeb Hossain | Frontend Development | [View commit](https://github.com/theReal-Tarin/RentShare_BD/commit/ab22af4) |
| Tarin | Database Development | [View commit](https://github.com/theReal-Tarin/RentShare_BD/commit/e6b6236) |
| Simi | Backend Development | [View commit](https://github.com/theReal-Tarin/RentShare_BD/commit/bc1f469) |

## Project Structure

    rentshare-bd-final/
    ├── app/
    │   ├── api/
    │   ├── components/
    │   ├── lib/
    │   ├── legal/
    │   ├── page.tsx
    │   └── layout.tsx
    ├── audit/
    ├── docs/
    ├── public/
    ├── tests/
    ├── DATABASE_SCHEMA.md
    ├── firebase.json
    ├── firestore.indexes.json
    └── package.json

## Installation

    git clone https://github.com/theReal-Tarin/RentShare_BD.git
    cd RentShare_BD/rentshare-bd-final
    npm ci

Configure the required environment variables using
your own authorized Firebase and other service
credentials.

Start the development server:

    npm run dev

Create a production build:

    npm run build

## Documentation

- [Feature List](rentshare-bd-final/docs/FEATURE_LIST.md)
- [System Architecture](rentshare-bd-final/docs/SYSTEM_ARCHITECTURE.md)
- [Database Schema](rentshare-bd-final/DATABASE_SCHEMA.md)
- [Project Report](rentshare-bd-final/docs/PROJECT_REPORT.md)
- [User Guide](rentshare-bd-final/docs/USER_GUIDE.md)
- [Payment Provider Requirements](rentshare-bd-final/docs/PAYMENT_PROVIDER_REQUIREMENTS.md)

## Validation Status

- Source compilation: Passed
- TypeScript validation: Passed
- Production build with isolated Firebase configuration: Passed
- Static page generation: Passed
- Team integration: Completed

## Current Limitations

Live payment processing requires official payment
provider authorization and integration.

NID verification uses administrative review for
authorized accounts rather than direct government
database integration.

Production credentials are intentionally excluded
from this public repository.

## Academic Project

Department of Software Engineering
Daffodil International University, Bangladesh

December 2026

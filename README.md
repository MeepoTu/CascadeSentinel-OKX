# CascadeSentinel-OKX (Predator Core)

**Version:** 1.0.0
**Target Event:** Pharos × Anvita Flow: Skill-to-Agent Dual Cascade Hackathon (Phase 1: Skill Layer)

## Overview
CascadeSentinel acts as a stateless Model Context Protocol (MCP) Server. It provides the tactical intelligence "brain" layered on top of the **OKX Agent TradeKit**, enabling autonomous agents to intercept liquidation trauma and deploy a Delta-Neutral ($\Delta = 0$) strategy.

## Features (Phase 1 Completed)
- **Standardized Reusability**: Highly composable Advanced Skill Module callable via MCP.
- **Context-Reduction Engine**: Calculates $B_{bps}$ locally using the OKX Agent TradeKit, preventing token window bloat.
- **Delta-Neutral Execution**: Automatically calculates Spot vs. Perpetual splits to harvest negative premium without directional risk.
- **Secure & Stateless**: Zero credential storage. Execution is deferred to the host TradeKit agent.

## Prerequisites
- Node.js (>= 18)
- OKX Agent TradeKit CLI (`@okx_ai/okx-trade-cli`)

## Installation & Build
```bash
npm install
npm run build
```

## Running the MCP Server
```bash
npm start
```
*Note: This server communicates via standard input/output (stdio) and should be invoked by an MCP-compatible LLM client.*

## Available Tool
- `sentinel_execute_delta_neutral_strangle`
  - `target_symbol` (string)
  - `min_negative_premium_bps` (number)
  - `max_capital_allocation_usd` (number)

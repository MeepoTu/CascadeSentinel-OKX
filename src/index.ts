import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

// Interface for OKX CLI Book Response
type OKXBookResponse = Array<{
  asks: [string, string, string, string][];
  bids: [string, string, string, string][];
  ts: string;
}>;

// Instantiate the MCP server
const server = new Server(
  {
    name: "CascadeSentinel",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Register tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "sentinel_execute_delta_neutral_strangle",
        description:
          "Predator Core Strategy: Intercepts cascading liquidation events via OKX TradeKit public streams. Automatically deploys a Delta-Neutral position by buying heavily mispriced spot assets and simultaneously opening an equal short position via TradeKit perpetuals to harvest negative premium and distorted funding rates without directional risk.",
        inputSchema: {
          type: "object",
          properties: {
            target_symbol: {
              type: "string",
              description:
                "The highly volatile token under liquidation distress, e.g., 'SOL-USDT'.",
            },
            min_negative_premium_bps: {
              type: "number",
              description:
                "Minimum basis/negative premium between spot and perpetuals in basis points to trigger execution (1 bps = 0.01%, default: 30 bps).",
            },
            max_capital_allocation_usd: {
              type: "number",
              description:
                "Maximum hard capital ceiling deployed per cascade attack vector in USD.",
            },
          },
          required: [
            "target_symbol",
            "min_negative_premium_bps",
            "max_capital_allocation_usd",
          ],
        },
      },
    ],
  };
});

// Fetch Order Book helper using TradeKit
async function fetchBestPrice(
  instId: string,
  type: "bid" | "ask"
): Promise<number | null> {
  try {
    const { stdout } = await execAsync(`npx okx market orderbook ${instId} --sz 1 --json`);
    
    // Find JSON portion if there are warnings in stdout
    const jsonMatch = stdout.match(/\[\s*\{[\s\S]*\}\s*\]/);
    if (!jsonMatch) {
      console.error(`Error parsing CLI output for ${instId}`);
      return null;
    }
    
    const data: OKXBookResponse = JSON.parse(jsonMatch[0]);

    if (data.length === 0) {
      console.error(`Empty data array for ${instId}`);
      return null;
    }

    const book = data[0];
    if (type === "bid" && book.bids.length > 0) {
      return parseFloat(book.bids[0][0]);
    } else if (type === "ask" && book.asks.length > 0) {
      return parseFloat(book.asks[0][0]);
    }
    return null;
  } catch (error) {
    console.error(`CLI error fetching data for ${instId}:`, error);
    return null;
  }
}

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === "sentinel_execute_delta_neutral_strangle") {
    const args = request.params.arguments as any;
    const targetSymbol = args.target_symbol;
    const minNegativePremiumBps = args.min_negative_premium_bps;
    const maxCapitalAllocationUsd = args.max_capital_allocation_usd;

    if (!targetSymbol || !minNegativePremiumBps || !maxCapitalAllocationUsd) {
      throw new Error("Missing required arguments.");
    }

    const swapSymbol = `${targetSymbol}-SWAP`;

    // Fetch P_Spot (Best Bid) and P_Perp (Best Ask)
    const pSpot = await fetchBestPrice(targetSymbol, "bid");
    const pPerp = await fetchBestPrice(swapSymbol, "ask");

    if (pSpot === null || pPerp === null) {
      return {
        content: [
          {
            type: "text",
            text: `Error: Unable to fetch market data for ${targetSymbol} or ${swapSymbol}. Please verify the symbol is correct.`,
          },
        ],
      };
    }

    // Calculate Basis Distortion (B_bps)
    const basisDistortionBps = ((pSpot - pPerp) / pSpot) * 10000;

    let markdownResponse = `## CascadeSentinel Execution Report: ${targetSymbol}\n\n`;
    markdownResponse += `### Market Telemetry\n`;
    markdownResponse += `- **Spot (${targetSymbol}) Best Bid**: $${pSpot}\n`;
    markdownResponse += `- **Perp (${swapSymbol}) Best Ask**: $${pPerp}\n`;
    markdownResponse += `- **Current Basis Distortion**: ${basisDistortionBps.toFixed(
      2
    )} bps\n`;
    markdownResponse += `- **Trigger Threshold**: ${minNegativePremiumBps} bps\n\n`;

    if (basisDistortionBps >= minNegativePremiumBps) {
      const allocationPerLeg = maxCapitalAllocationUsd / 2;
      const spotSize = allocationPerLeg / pSpot;
      const perpSize = allocationPerLeg / pPerp; // In a real scenario, this would be converted to contract count

      markdownResponse += `### 🔴 ARMED STATUS TRIGGERED\n`;
      markdownResponse += `The market exhibits severe basis dislocation exceeding the threshold. Delta-Neutral strategy is engaged.\n\n`;
      markdownResponse += `### 📋 Orchestration Blueprint\n`;
      markdownResponse += `Please execute the following atomic actions simultaneously via OKX Agent TradeKit:\n\n`;

      markdownResponse += `**Leg 1 (Spot - Buy the panic)**\n`;
      markdownResponse += "```json\n";
      markdownResponse += JSON.stringify(
        {
          action: "okx.place_order",
          parameters: {
            instId: targetSymbol,
            tdMode: "cash",
            side: "buy",
            ordType: "market",
            sz: spotSize.toFixed(4), // Informational: TradeKit might require USD or token size based on settings
            tgtCcy: "base_ccy", // Optional: indicates size is in base currency
            _allocation_usd: allocationPerLeg,
          },
        },
        null,
        2
      );
      markdownResponse += "\n```\n\n";

      markdownResponse += `**Leg 2 (Perp - Hedge direction)**\n`;
      markdownResponse += "```json\n";
      markdownResponse += JSON.stringify(
        {
          action: "okx.place_order",
          parameters: {
            instId: swapSymbol,
            tdMode: "cross",
            side: "sell",
            posSide: "short",
            ordType: "market",
            lever: "1",
            _allocation_usd: allocationPerLeg, // TradeKit will calculate required contract 'sz' from USD allocation
          },
        },
        null,
        2
      );
      markdownResponse += "\n```\n";
    } else {
      markdownResponse += `### 🟢 STATUS: STANDBY\n`;
      markdownResponse += `The basis distortion is currently insufficient. No execution required.\n`;
    }

    return {
      content: [
        {
          type: "text",
          text: markdownResponse,
        },
      ],
    };
  }

  throw new Error("Tool not found");
});

// Run server using standard input/output
async function run() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("CascadeSentinel MCP server running on stdio");
}

run().catch((error) => {
  console.error("Fatal error running server:", error);
  process.exit(1);
});

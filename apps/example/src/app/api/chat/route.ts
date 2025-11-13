import { smoothStream, convertToModelMessages } from "ai";
import type { NextRequest } from "next/server";
import { buildAppContext } from "@/ai/agents/shared";
import { triageAgent } from "@/ai/agents/triage";
import { checkRateLimit, getClientIP } from "@/lib/rate-limiter";

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIP(request);
    const { success, remaining } = await checkRateLimit(ip);

    if (!success) {
      return new Response(
        JSON.stringify({
          error: "Rate limit exceeded. Please try again later.",
          remaining,
        }),
        {
          status: 429,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    // Get only the last message from client
    const { message: messageObj, id } = await request.json();

    if (!messageObj) {
      return new Response(JSON.stringify({ error: "No message provided" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Convert UIMessage to ModelMessage format
    // Extract content from parts array (UIMessage format) or fallback to text/content
    let content = "";
    if (messageObj.parts && Array.isArray(messageObj.parts)) {
      // Extract text from parts array
      const textParts = messageObj.parts.filter((part: any) => part.type === "text");
      content = textParts.map((part: any) => part.text).join("");
    } else {
      content = messageObj.text || messageObj.content || "";
    }

    const message = {
      role: messageObj.role as "user" | "assistant" | "system",
      content,
    };

    const userId = `user-${ip}`;

    const appContext = buildAppContext({
      userId,
      fullName: "John Doe",
      companyName: "Acme Inc.",
      baseCurrency: "USD",
      locale: "en-US",
      timezone: "America/New_York",
      chatId: id,
    });

    return triageAgent.toUIMessageStream({
      messages: [message],
      strategy: "auto",
      maxRounds: 5,
      maxSteps: 10,
      context: appContext,
      experimental_transform: smoothStream({ chunking: "word" }),
      sendReasoning: true,
      sendSources: true,
    });
  } catch (error) {
    console.error("Chat API error:", error);
    return new Response(
      JSON.stringify({
        error: "Internal server error",
        details: error instanceof Error ? error.message : "Unknown error",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}

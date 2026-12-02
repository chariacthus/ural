import { TEST_DATABASE_URL } from "./urls";

// Throwaway values for tests only. None of these is a real secret.
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.DATABASE_DRIVER = "pg";
process.env.SESSION_PEPPER = "test-pepper-test-pepper-test-pepper-0123456789";
process.env.OWNER_KEY = "test-owner-key";
process.env.OPENROUTER_API_KEY = "test-openrouter-key";
process.env.TAVILY_API_KEY = "test-tavily-key";

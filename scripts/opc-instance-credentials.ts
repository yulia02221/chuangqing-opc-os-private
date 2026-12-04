import { ensureAgentJwtSecret, ensureToolActionSigningSecret } from "../cli/src/config/env.js";

// The server loads its instance .env at startup. Use Paperclip's standard
// generators so worker credentials never enter the repository or terminal.
ensureAgentJwtSecret();
ensureToolActionSigningSecret();

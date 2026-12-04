import { createContext } from "react";
import type { To } from "react-router-dom";

// Embedded pages can keep their existing links while the host owns their URL.
export const RouteScopeContext = createContext<(path: To) => To>((path) => path);

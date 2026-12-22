import { termHierarchy } from "./termProjection.js";
self.onmessage = ({ data: { rows, size } }) => self.postMessage(termHierarchy(rows, size));

import { createPasswordHasher } from "./passwordHash";

export const testPasswordHasher = createPasswordHasher({ iterations: 1000 });

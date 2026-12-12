import { z } from "zod";

// zod compiles validators with eval when it can; the content policy forbids eval, so it must not even try.
// Schemas probe for eval as soon as they are created, so this module has to be the first import of the app.
z.config({ jitless: true });

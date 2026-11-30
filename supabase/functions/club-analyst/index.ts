// @ts-types="../_shared/club-analyst.d.mts"
import { makeAnalystHandler } from '../_shared/club-analyst.mjs';

Deno.serve(makeAnalystHandler(name => Deno.env.get(name)));

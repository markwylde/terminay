/**
 * The desktop holder's own process. A server starts it detached, with
 * `node <this file>`, and it outlives that server.
 */
import { joinWorkloadGroup, resetOwnOomScore } from '../serviceCgroup/index.js';
import { runDesktopHolderProcess } from './holderProcess.js';

// The desktop and every application in it are workload, not the server: move
// to workload/desktop and give up the server's protection from the
// out-of-memory killer before starting any of it (ADR-0194).
joinWorkloadGroup('desktop');
resetOwnOomScore();
await runDesktopHolderProcess();

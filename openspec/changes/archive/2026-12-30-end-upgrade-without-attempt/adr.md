## ADR review

Reviewed ADR-0125 (server-owned upgrade attempts), ADR-0028 (watch-first observation and one-shot deadlines), and the applicable parts of ADR-0062 (server upgrades). The client bounds its own wait for an attempt. The server still owns any attempt and its ending. This change introduces no durable architecture decision.

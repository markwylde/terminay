# ADR-0241: Foreground program reports in terminal fallback

Status: accepted, supersedes ADR-0182 in part
Date: 2026-12-27
Supersedes: ADR-0182 (only the exclusion of reports from fallback)

## Context

A program can hold the terminal foreground while idle. Codex reports this explicitly before a first prompt gives the detector a journal. ADR-0182 forwarded the report to session sources alone, leaving fallback activity stuck on working.

## Decision

The server continues answering OSC 7501 queries with the fixed reply outside the input path and forwarding records to session sources. For fallback only, the server may use a live root idle or working report while its app matches the observed foreground executable. The report cannot establish a session, change binding, override a provider or affect another terminal.

## Consequences

A matching program can describe its own fallback activity. Command and foreground changes retire that evidence. Wrappers whose executable differs from the reported app retain ordinary fallback. Agent detection stays with the library.

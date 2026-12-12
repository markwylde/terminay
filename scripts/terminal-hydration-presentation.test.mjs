// Renders the terminal tab and panel bundled from source, so it needs the
// workspace packages built: it runs in test:scripts:built.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// @covers terminal-workspace: Hydration presentation for an inactive tab

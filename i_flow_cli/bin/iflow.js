#!/usr/bin/env node
const { buildProgram } = require("../src/index");

buildProgram().parseAsync(process.argv);

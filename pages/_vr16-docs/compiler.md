---
layout: default
title: Compiler
tab_title: site.tech.vr16.compiler
toc: true
order: 4
anchor: true
sidenav: true
collection: vr16-docs
---

# VRScript
A simple compiler for [vr-asm](./assembler.html) written in Python, being the highest in the abstraction order of computing. On the contrary this runs on x64 and not on vr16-isa.

VRScript is the name of language for which "software" to be developed on the CPU.

## Features
1. Comments can be made using "{% include cb.html text="&#96;&#96;" %}" (double backtick).
2. Register assignments: {% include cb.html text="<register> = <int>" %} - only {% include cb.html text="r0" %}, {% include cb.html text="r1" %}, {% include cb.html text="r2" %}, {% include cb.html text="r3" %} are valid left-hand sides.
3. Arithmetic calls: {% include cb.html text="<instruction>(<store_at>, <operand_one>, <operand_two>)" %} - supported instructions are {% include cb.html text="add" %}, {% include cb.html text="sub" %}, {% include cb.html text="mul" %}, {% include cb.html text="div" %}.
4. For loops: {% include cb.html text="for <var> in <n> { <reg> <op> <value> }" %} - runs the body {% include cb.html text="n" %} times.
    - {% include cb.html text="<n>" %} must be an integer in range {% include cb.html text="0..VR16_MAX_FOR_LOOP_ITERATIONS" %} (default max: {% include cb.html text="10000" %}) to prevent huge compile-time unroll output.
    - Supported loop body operators: 
        - {% include cb.html text="++" %} → {% include cb.html text="addi" %}
        - {% include cb.html text="--" %} → {% include cb.html text="subi" %}
        - {% include cb.html text="**" %} → {% include cb.html text="muli" %}
        - {% include cb.html text="//" %} → {% include cb.html text="divi" %}
    - Example: {% include cb.html text="for i in 4 { r3 ++ 2 }" %} emits {% include cb.html text="addi r3, 2;" %} four times.

## Working
1. {% include cb.html text="compiler.py" %}
Runs in a similar fashion to the assembler.
- Line by line is parsed.
- <span class="cb">&#96;&#96;</span> are comments. 

2. {% include cb.html text="extractor.py" %}
- Based on opcode, an extractor function is chosen.
- This function further rights the correct assembly code in to a {% include cb.html text=".asm" %} file.


{%
    include paginate.html
	back="/vr16-docs/assembler.html"
    next="/pages/ventures/vr16.html"
	_back="Assembler"
    _next="VR16 Home Page"
%}

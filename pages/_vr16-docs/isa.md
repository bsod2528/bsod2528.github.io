---
layout: default
title: Instruction Set
tab_title: site.tech.vr16.isa
toc: true
order: 2
anchor: true
sidenav: true
collection: vr16-docs
---

VR16 CPU [Home Page](/pages/ventures/vr16.html)
{:.info}

# VR16-ISA

## Arithmetic instructions

1. {% include cb.html text="add" %}:
```md
0000 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

2. {% include cb.html text="addi" %}:
```md
0001 | 00 | 0000000000
opcode | store_at | 10-bit immediate value
```

3. {% include cb.html text="sub" %}:
```md
0010 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

4. {% include cb.html text="subi" %}:
```md
0011 | 00 | 0000000000
opcode | store_at | 10-bit immediate value
```

5. {% include cb.html text="mul" %}:
```md
0100 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

6. {% include cb.html text="muli" %}:
```md
0101 | 00 | 0000000000
opcode | store_at | 10-bit immediate value
```

7. {% include cb.html text="div" %}:
```md
0110 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

8. {% include cb.html text="divi" %}:
```md
0111 | 00 | 0000000000
opcode | store_at | 10-bit immediate value
```

### Exact immediate arithmetic semantics ({% include cb.html text="ADDI" %}, {% include cb.html text="SUBI" %}, {% include cb.html text="MULI" %}, {% include cb.html text="DIVI" %})

For all immediate arithmetic opcodes ({% include cb.html text="0001" %}, {% include cb.html text="0011" %}, {% include cb.html text="0101" %}, {% include cb.html text="0111" %}), the encoding and execution model are intentionally accumulator-style:

- Bits {% include cb.html text="[11:10]" %} ({% include cb.html text="store_at" %}) are both:
  - the **destination register**, and
  - the **source register** ({% include cb.html text="operand_one" %}).
- Bits {% include cb.html text="[9:0]" %} are a **10-bit unsigned immediate**.
- Assembly literals for {% include cb.html text="imm10" %} are accepted in **base-10 only** (e.g., {% include cb.html text="0" %}, {% include cb.html text="17" %}, {% include cb.html text="1023" %}).
- Valid {% include cb.html text="imm10" %} range is **{% include cb.html text="0..1023" %}**, interpreted as an **unsigned** value.
- Immediate is **zero-extended** to 16 bits before ALU use.
- Execution formulas:
  - {% include cb.html text="ADDI rd, imm10" %}: {% include cb.html text="R[rd] <- R[rd] + zero_extend(imm10)" %}
  - {% include cb.html text="SUBI rd, imm10" %}: {% include cb.html text="R[rd] <- R[rd] - zero_extend(imm10)" %}
  - {% include cb.html text="MULI rd, imm10" %}: {% include cb.html text="R[rd] <- R[rd] * zero_extend(imm10)" %}
  - {% include cb.html text="DIVI rd, imm10" %}: {% include cb.html text="R[rd] <- R[rd] / zero_extend(imm10)" %}

> [!NOTE]
> **Assembler validation rule (immediate arithmetic family):** non-base-10 literals or values outside {% include cb.html text="0..1023" %} raise {% include cb.html text="Invalid immediate ... Expected a base-10 integer in range 0 to 1023." %}

#### Worked examples
<!-- `)` used don't work -->
1. {% include cb.html text="addi r1, 5" %}

- Before: {% include cb.html text="R1 = 12" %}
- Encoded fields:
  - opcode={% include cb.html text="0001" %}
  - {% include cb.html text="store_at" %} ({% include cb.html text="r1" %}) = {% include cb.html text="01" %}
  - imm10 ({% include cb.html text="5" %}) = {% include cb.html text="0000000101" %}
- 16-bit instruction: {% include cb.html text="0001 01 0000000101" %}
- ALU inputs:
  - {% include cb.html text="operand_one = R1 = 12" %}
  - {% include cb.html text="operand_two = zero_extend(5) = 5" %}
- After: {% include cb.html text="R1 = 17" %}

2. {% include cb.html text="subi r2, 3" %}

- Before: {% include cb.html text="R2 = 20" %}
- 16-bit instruction: {% include cb.html text="0011 10 0000000011" %}
- After: {% include cb.html text="R2 = 17" %}

3. {% include cb.html text="muli r0, 4" %}

- Before: {% include cb.html text="R0 = 7" %}
- 16-bit instruction: {% include cb.html text="0101 00 0000000100" %}
- After: {% include cb.html text="R0 = 28" %}

4. {% include cb.html text="divi r3, 6" %}

- Before: {% include cb.html text="R3 = 30" %}
- 16-bit instruction: {% include cb.html text="0111 11 0000000110" %}
- After: {% include cb.html text="R3 = 5" %}

9. {% include cb.html text="shift" %}:
```md
1000 | 00 | 0 | 00000000
opcode | shift_at | direction | 9-bit shift amount
```

10. {% include cb.html text="jmp" %}:
```md
1001 | 000000000000 |
opcode | jump_to_12_bit_address for now
```

- Assembly literals for {% include cb.html text="jump_address" %} are accepted in **base-10 only**.
- Valid {% include cb.html text="jump_address" %} range is **{% include cb.html text="0..4095" %}**, interpreted as an **unsigned** address.

> [!NOTE]
> **Assembler validation rule (jump family):** non-base-10 literals or values outside {% include cb.html text="0..4095" %} raise {% include cb.html text="Invalid jump address ... Expected a base-10 integer in range 0 to 4095." %}

### Rule for future immediate/address-bearing instructions

Any future instruction that carries an immediate/address field should follow the same assembler-facing contract:

- literal input is **base-10 only**,
- the accepted range is the instruction field width interpreted as **unsigned**,
- out-of-range or non-decimal input should raise an {% include cb.html text="Invalid ... Expected a base-10 integer in range ..." %} error matching the extractor style.

13. {% include cb.html text="cjmp" %}:
```md
1010 | 00 | 00 | 00000000
opcode | reg_to_check | condition | 8-bit jump address
```

> {% include cb.html text="jeq" %} - 00 - jump equal - if {% include cb.html text="x == y" %}
> {% include cb.html text="jne" %} - 01 - jump not equal to - if {% include cb.html text="x != y" %}
> {% include cb.html text="jgt" %} - 10 - jump greater than - if {% include cb.html text="x > y" %}
> {% include cb.html text="jlt" %} - 11 - jump less than - if {% include cb.html text="x < y" %}

12. {% include cb.html text="and" %}:
```md
1011 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

13. {% include cb.html text="or" %}:
```md
1100 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

14. {% include cb.html text="not" %}:
```md
1101 | 00 | 00 | xxxxxxxx
opcode | store_at | operand_one | dont-care values
```

15. {% include cb.html text="xor" %}:
```md
1110 | 00 | 00 | 00 | xxxxxx
opcode | store_at | operand_one | operand_two | dont-care values
```

16. {% include cb.html text="halt" %}:
```md
1111 | xxxxxxxxxxxx
opcode | dont-care values
```

Kept only basic LOGIC operations as others can be done from these.

<!-- ## Pseudo Instructions
These instructions aren't built into the CPU, running other instructions gives the same output, thus they're called pseudo instructions.

17. `mov`:
```md
mov 
``` -->


{%
    include paginate.html
	back="/vr16-docs/working.html"
    next="/vr16-docs/assembler.html"
	_back="Working"
    _next="Assembler"
%}

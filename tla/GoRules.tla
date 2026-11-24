------------------------------ MODULE GoRules ------------------------------
(***************************************************************************)
(* Go rules on an N x N board, as src/engine.mjs plays them: a placement   *)
(* first removes the opponent groups next to it left without liberties,    *)
(* then is refused if its own group has none (suicide), or if it recreates *)
(* the board from before the previous move (simple ko). No superko.        *)
(*                                                                         *)
(* Operators only, no variables: Engine.tla checks the rules on their own, *)
(* and Game.tla uses them for the positions in its game tree.              *)
(***************************************************************************)
EXTENDS Integers, FiniteSets

CONSTANT N

Points == (0 .. N - 1) \X (0 .. N - 1)
Colors == {"black", "white"}
Empty == "empty"
Opp(c) == IF c = "black" THEN "white" ELSE "black"

Adjacent(p, q) ==
    \/ p[1] = q[1] /\ (p[2] - q[2] = 1 \/ q[2] - p[2] = 1)
    \/ p[2] = q[2] /\ (p[1] - q[1] = 1 \/ q[1] - p[1] = 1)

Neighbours(p) == {q \in Points : Adjacent(p, q)}

EmptyBoard == [p \in Points |-> Empty]

Stones(b, c) == {q \in Points : b[q] = c}

\* The points connected to the stones in S through stones of the same colour.
RECURSIVE Grow(_, _)
Grow(b, S) ==
    LET T == S \cup {q \in Points : \E p \in S : Adjacent(p, q) /\ b[q] = b[p]}
    IN  IF T = S THEN S ELSE Grow(b, T)

Group(b, p) == Grow(b, {p})

HasLiberty(b, p) == \E s \in Group(b, p) : \E q \in Neighbours(s) : b[q] = Empty

Placed(b, p, c) == [b EXCEPT ![p] = c]

\* The opponent stones a placement takes off: whole groups next to it left without liberties.
Captured(b, p, c) ==
    LET pb == Placed(b, p, c)
    IN  UNION {Group(pb, q) : q \in {q \in Neighbours(p) : pb[q] = Opp(c) /\ ~HasLiberty(pb, q)}}

\* The board after a placement and its captures.
After(b, p, c) ==
    LET pb  == Placed(b, p, c)
        cap == Captured(b, p, c)
    IN  [q \in Points |-> IF q \in cap THEN Empty ELSE pb[q]]

(***************************************************************************)
(* Why the engine refuses a placement, checked in its order, or "ok".      *)
(* `ko` is {} or {the board before the previous move}: a set, so that      *)
(* "no ko board" needs no special value TLC would refuse to compare.       *)
(***************************************************************************)
Refusal(b, ko, p, c) ==
    IF b[p] # Empty THEN "occupied"
    ELSE IF ~HasLiberty(After(b, p, c), p) THEN "suicide"
    ELSE IF After(b, p, c) \in ko THEN "ko"
    ELSE "ok"
=============================================================================

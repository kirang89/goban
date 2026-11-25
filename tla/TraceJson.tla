----------------------------- MODULE TraceJson -----------------------------
(***************************************************************************)
(* Building JSON text, for the trace specs. TLC 1.7.4 has no JSON module,  *)
(* so a state is turned into a string here, kept in the `json` variable    *)
(* of EngineTrace.tla and GameTrace.tla, and read back by traces.sh.       *)
(***************************************************************************)
EXTENDS GoRules, Sequences, TLC

Q(s) == "\"" \o s \o "\""
Num(n) == ToString(n)

RECURSIVE Join(_, _)
Join(seq, sep) ==
    IF seq = <<>> THEN ""
    ELSE IF Len(seq) = 1 THEN Head(seq)
    ELSE Head(seq) \o sep \o Join(Tail(seq), sep)

Arr(seq) == "[" \o Join(seq, ",") \o "]"

\* fields is a sequence of <<name, json>> pairs, in the order given.
Obj(fields) == "{" \o Join([i \in 1 .. Len(fields) |-> Q(fields[i][1]) \o ":" \o fields[i][2]], ",") \o "}"

Null == "null"

\* The elements of a set of numbers, in order.
RECURSIVE Sorted(_)
Sorted(S) ==
    IF S = {} THEN <<>>
    ELSE LET m == CHOOSE m \in S : \A n \in S : m <= n IN <<m>> \o Sorted(S \ {m})

\* Points in the order src/engine.mjs lists stones: row by row (y), then x.
\* A point is <<x, y>>, both from 0, as in src/engine.mjs.
PointOrder == [i \in 1 .. N * N |-> <<(i - 1) % N, (i - 1) \div N>>]

PointJson(p) == Obj(<<<<"x", Num(p[1])>>, <<"y", Num(p[2])>>>>)

\* [{x, y, color}] for the stones on board b, as EngineState.stones.
StonesJson(b) ==
    LET occupied == SelectSeq(PointOrder, LAMBDA p : b[p] # Empty)
    IN  Arr([i \in 1 .. Len(occupied) |->
            Obj(<<<<"x", Num(occupied[i][1])>>, <<"y", Num(occupied[i][2])>>, <<"color", Q(b[occupied[i]])>>>>)])

\* null for no ko board, or the board it forbids recreating as a list of stones.
KoJson(ko) == IF ko = {} THEN Null ELSE StonesJson(CHOOSE b \in ko : TRUE)

\* [{x, y, reason}] for each point where colour c may not play, and why (GoRules' Refusal):
\* "occupied", "suicide" or "ko", as IllegalMoveError reasons in src/engine.mjs.
RefusedJson(b, ko, c) ==
    LET refused == SelectSeq(PointOrder, LAMBDA p : Refusal(b, ko, p, c) # "ok")
    IN  Arr([i \in 1 .. Len(refused) |->
            Obj(<<<<"x", Num(refused[i][1])>>, <<"y", Num(refused[i][2])>>, <<"reason", Q(Refusal(b, ko, refused[i], c))>>>>)])
=============================================================================

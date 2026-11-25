----------------------------- MODULE GameTrace -----------------------------
(***************************************************************************)
(* Game.tla with a record of the action that made each state, for random   *)
(* runs (traces.sh). It uses Game's actions as they are, so the runs are   *)
(* of the same model; this spec isn't model-checked. `json` holds each     *)
(* state as a line of JSON, which TLC writes out; the shape is in          *)
(* README.md. Indices in the JSON count from 0 (engine nodes and record    *)
(* entries); the ones in TLA+ count from 1.                                *)
(***************************************************************************)
EXTENDS Game, TraceJson

VARIABLES
    step,   \* ghost: [action |-> name, args |-> JSON of the arguments]
    json    \* ghost: the step and the state it reached, as one line of JSON (see traces.sh)

\* Where runs may play. TLC picks uniformly among next states, so on a 9x9 board plays would
\* outnumber every other action about 80 to 1 and runs would rarely pass or score. Playing only in
\* a 3x3 corner keeps the mix while the board, and so the code replaying it, is 9x9.
PlayArea == {p \in Points : p[1] < 3 /\ p[2] < 3}

tvars == <<vars, step, json>>

Named(name, args) == [action |-> name, args |-> args]
Who(h) == <<"h", Q(ToString(h))>>

\* An index into the engine or a record: 0 for the first, null for "no parent" (TLA+'s 0).
Idx(i) == IF i = 0 THEN Null ELSE Num(i - 1)

MoveJson(m) ==
    IF m.kind = "none" THEN Null
    ELSE IF IsPass(m) THEN Obj(<<<<"kind", Q("pass")>>, <<"color", Q(m.color)>>>>)
    ELSE Obj(<<<<"kind", Q("play")>>, <<"x", Num(m.point[1])>>, <<"y", Num(m.point[2])>>, <<"color", Q(m.color)>>>>)

EngineNodeJson(n) ==
    Obj(<<<<"parent", Idx(n.parent)>>,
          <<"move", MoveJson(n.move)>>,
          <<"stones", StonesJson(n.board)>>,
          <<"ko", KoJson(n.ko)>>,
          <<"toPlay", Q(n.toPlay)>>>>)

RecordJson(v) ==
    Arr([i \in 1 .. Len(v.record) |->
        Obj(<<<<"parent", Idx(v.record[i].parent)>>, <<"engine", Idx(v.record[i].eng)>>>>)])

EndedJson(v) ==
    IF v.ended = {} THEN Null
    ELSE Obj(<<<<"at", Idx(EndNode(v))>>, <<"counted", IF (CHOOSE e \in v.ended : TRUE).counted THEN "true" ELSE "false">>>>)

ValueJson(eng, v) ==
    Obj(<<<<"mode", Q(v.mode)>>,
          <<"cursor", Idx(v.cursor)>>,
          <<"phase", Q(PhaseIn(eng, v))>>,
          <<"latest", Idx(Latest(v))>>,
          <<"ended", EndedJson(v)>>,
          <<"resumed", Arr([i \in 1 .. Cardinality(v.resumed) |-> Idx(Sorted(v.resumed)[i])])>>,
          <<"record", RecordJson(v)>>>>)

RECURSIVE Listed(_)
Listed(S) == IF S = {} THEN <<>> ELSE LET x == CHOOSE x \in S : TRUE IN <<x>> \o Listed(S \ {x})
HolderOrder == Listed(Holders)

StateJsonOf(eng, vals) ==
    Obj(<<<<"size", Num(N)>>,
          <<"engine", Arr([k \in 1 .. Len(eng) |-> EngineNodeJson(eng[k])])>>,
          <<"values", Obj([i \in 1 .. Len(HolderOrder) |-> <<ToString(HolderOrder[i]), ValueJson(eng, vals[HolderOrder[i]])>>])>>>>)

StepJsonOf(s, eng, vals) ==
    Obj(<<<<"action", Q(s.action)>>, <<"args", s.args>>, <<"state", StateJsonOf(eng, vals)>>>>)

TInit == Init /\ step = Named("Init", Obj(<<>>)) /\ json = StepJsonOf(step, engine, val)

\* Game's Next, with the arguments of each action kept.
TNext ==
    \E h \in Holders :
        \/ \E p \in PlayArea : Play(h, p)
            /\ step' = Named("Play", Obj(<<Who(h), <<"x", Num(p[1])>>, <<"y", Num(p[2])>>>>))
        \/ Pass(h) /\ step' = Named("Pass", Obj(<<Who(h)>>))
        \/ Resign(h) /\ step' = Named("Resign", Obj(<<Who(h)>>))
        \/ AcceptScore(h) /\ step' = Named("AcceptScore", Obj(<<Who(h)>>))
        \/ ResumePlay(h) /\ step' = Named("ResumePlay", Obj(<<Who(h)>>))
        \/ \E i \in 1 .. Len(val[h].record) : GoToMove(h, i)
            /\ step' = Named("GoToMove", Obj(<<Who(h), <<"node", Num(i - 1)>>>>))
        \/ \E m \in Modes : SetMode(h, m) /\ step' = Named("SetMode", Obj(<<Who(h), <<"mode", Q(m)>>>>))
        \/ \E g \in Holders \ {h} : Fork(h, g) /\ step' = Named("Fork", Obj(<<Who(h), <<"g", Q(ToString(g))>>>>))

TSpec == TInit /\ [][TNext /\ json' = StepJsonOf(step', engine', val')]_tvars

-----------------------------------------------------------------------------
=============================================================================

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

\* Why each action of Game would be refused in value v, as the codes of src/game.mjs, in the order
\* the code checks them: every guard of the action that fails, so the first is the one the code
\* reports. Empty means the action is allowed. These are the guards of Play, Pass, Resign,
\* AcceptScore, ResumePlay and SetMode (to the other mode), one for one; the bound on nodes (MaxNodes) isn't a rule, so it isn't
\* here. For Play this is everything about the position (the latest move, the phase); which
\* points refused is separate (PointsRefusedJson), and comes after.
NotLiveR(v) == IF Live(v) THEN <<>> ELSE <<"not-at-latest-move">>
NotLatestR(v) == IF AtLatest(v) THEN <<>> ELSE <<"not-at-latest-move">>
PlayingR(eng, v) ==
    IF PhaseIn(eng, v) = "over" THEN <<"game-over">>
    ELSE IF PhaseIn(eng, v) = "scoring" THEN <<"scoring">>
    ELSE <<>>
ResignR(eng, v) == NotLatestR(v) \o (IF PhaseIn(eng, v) = "over" THEN <<"game-over">> ELSE <<>>)
AcceptScoreR(eng, v) == NotLatestR(v) \o (IF PhaseIn(eng, v) # "scoring" THEN <<"not-scoring">> ELSE <<>>)
ResumePlayR(eng, v) ==
    NotLiveR(v) \o (IF PhaseIn(eng, v) \in {"over", "scoring"} THEN <<>> ELSE <<"not-scoring">>)
\* SetMode to the other mode: only a play-mode game without a result is refused.
SetModeR(v) == IF v.mode = "play" /\ v.ended = {} THEN <<"game-in-progress">> ELSE <<>>

\* A point can only be refused if it has a stone, or its neighbours are all stones (suicide), or the
\* engine has a ko board and an opponent stone touches it with no other liberty than the point (a
\* ko recapture takes one stone). Otherwise it has a liberty and captures nothing. Looking only at
\* those points keeps the 81 points of a 9x9 board from being worked through, which made runs much
\* slower.
Near(p) == {q \in {<<p[1] + 1, p[2]>>, <<p[1] - 1, p[2]>>, <<p[1], p[2] + 1>>, <<p[1], p[2] - 1>>} : q \in Points}
Candidate(b, ko, p, c) ==
    \/ b[p] # Empty
    \/ \A q \in Near(p) : b[q] # Empty
    \/ ko # {} /\ \E q \in Near(p) : b[q] = Opp(c) /\ \A r \in Near(q) \ {p} : b[r] # Empty

PointsRefusedJson(b, ko, c) ==
    LET refused == SelectSeq(PointOrder, LAMBDA p : Candidate(b, ko, p, c) /\ Refusal(b, ko, p, c) # "ok")
    IN  Arr([i \in 1 .. Len(refused) |->
            Obj(<<<<"x", Num(refused[i][1])>>, <<"y", Num(refused[i][2])>>, <<"reason", Q(Refusal(b, ko, refused[i], c))>>>>)])

StringsJson(s) == Arr([i \in 1 .. Len(s) |-> Q(s[i])])

\* What each caller may not do: for Play, the reasons that apply to every point and then the
\* points refused for their own reasons, as in an Engine trace; the others, their reasons.
RefusedActionsJson(eng, v) ==
    LET n == eng[v.record[v.cursor].eng]
    IN  Obj(<<<<"play", Obj(<<<<"blocked", StringsJson(NotLiveR(v) \o PlayingR(eng, v))>>,
                              <<"points", PointsRefusedJson(n.board, n.ko, n.toPlay)>>>>)>>,
              <<"pass", StringsJson(NotLiveR(v) \o PlayingR(eng, v))>>,
              <<"resign", StringsJson(ResignR(eng, v))>>,
              <<"acceptScore", StringsJson(AcceptScoreR(eng, v))>>,
              <<"resumePlay", StringsJson(ResumePlayR(eng, v))>>,
              <<"setMode", StringsJson(SetModeR(v))>>>>)

ValueJson(eng, v) ==
    Obj(<<<<"mode", Q(v.mode)>>,
          <<"cursor", Idx(v.cursor)>>,
          <<"phase", Q(PhaseIn(eng, v))>>,
          <<"latest", Idx(Latest(v))>>,
          <<"ended", EndedJson(v)>>,
          <<"resumed", Arr([i \in 1 .. Cardinality(v.resumed) |-> Idx(Sorted(v.resumed)[i])])>>,
          <<"record", RecordJson(v)>>,
          <<"refused", RefusedActionsJson(eng, v)>>>>)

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

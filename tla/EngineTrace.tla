---------------------------- MODULE EngineTrace ----------------------------
(***************************************************************************)
(* Engine.tla with a record of the action that made each state, for random *)
(* runs (traces.sh). It uses Engine's actions as they are, so the runs are *)
(* of the same model; this spec isn't model-checked. `json` holds each     *)
(* state as a line of JSON, which TLC writes out; the shape is in          *)
(* README.md.                                                              *)
(***************************************************************************)
EXTENDS Engine, TraceJson

VARIABLES
    step,   \* ghost: [action |-> name, args |-> JSON of the arguments]
    json    \* ghost: the step and the state it reached, as one line of JSON (see traces.sh)

tvars == <<vars, step, json>>

Named(name, args) == [action |-> name, args |-> args]

StateJsonOf(b, next, caps, k) ==
    Obj(<<<<"size", Num(N)>>,
          <<"stones", StonesJson(b)>>,
          <<"next", Q(next)>>,
          <<"captures", Obj(<<<<"black", Num(caps["black"])>>, <<"white", Num(caps["white"])>>>>)>>,
          <<"ko", KoJson(k)>>,
          <<"refused", RefusedJson(b, k, next)>>>>)

StepJsonOf(s, b, next, caps, k) ==
    Obj(<<<<"action", Q(s.action)>>, <<"args", s.args>>, <<"state", StateJsonOf(b, next, caps, k)>>>>)

TInit == Init /\ step = Named("Init", Obj(<<>>)) /\ json = StepJsonOf(step, board, toPlay, prisoners, ko)

TNext ==
    \/ \E p \in Points : Play(p) /\ step' = Named("Play", PointJson(p))
    \/ Pass /\ step' = Named("Pass", Obj(<<>>))

TSpec == TInit /\ [][TNext /\ json' = StepJsonOf(step', board', toPlay', prisoners', ko')]_tvars
=============================================================================

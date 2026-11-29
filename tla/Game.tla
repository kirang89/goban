------------------------------- MODULE Game --------------------------------
(***************************************************************************)
(* The game core (src/game.mjs) as a state machine.                       *)
(*                                                                         *)
(* A game is an immutable value, and callers keep whichever values they    *)
(* like. Every value derived from one new game shares one engine, which    *)
(* only grows; a value maps each node of its own record onto an engine     *)
(* node, and a move's ID is that engine node. So two values that went      *)
(* different ways can both add moves, and the IDs must still never clash.  *)
(*                                                                         *)
(* `val[h]` is the value caller h holds. Fork(h, g) is g picking up h's    *)
(* value, which is how "keep an earlier value and go on from it" happens.  *)
(*                                                                         *)
(* Modelled: play, pass, resign, goToMove (and so nextMove and             *)
(* previousMove), acceptScore, resumePlay, setMode.                        *)
(* Left out: marks, comments and markGroup (they don't change the tree or  *)
(* the phase), SGF files (setup stones, PL, a file's RE), and the serial   *)
(* that keeps IDs from different new games apart.                          *)
(***************************************************************************)
EXTENDS GoRules, Sequences, TLC

CONSTANTS
    Holders,     \* callers holding values
    MaxNodes     \* bounds the search: engine nodes, which also bounds each record

VARIABLES
    engine,      \* sequence of engine nodes; index = move ID
    val          \* val[h]: the value h holds

vars == <<engine, val>>

Modes == {"play", "review"}

NoPoint == <<N, N>>
NoMove == [kind |-> "none", point |-> NoPoint, color |-> "none"]
PlayMove(p, c) == [kind |-> "play", point |-> p, color |-> c]
PassMove(c) == [kind |-> "pass", point |-> NoPoint, color |-> c]
IsPass(m) == m.kind = "pass"

EngineNode(parent, move, b, k, next) ==
    [parent |-> parent, move |-> move, board |-> b, ko |-> k, toPlay |-> next]

Min(S) == CHOOSE m \in S : \A n \in S : m <= n

(***************************************************************************)
(* A value. `record` is its tree: entry i has its parent's index (0 for    *)
(* the start) and its engine node. `ended` is {} or {[node, counted]}.     *)
(* `resumed` holds the moves where scoring was declined. `live`: the value  *)
(* has been in play mode.                                                  *)
(***************************************************************************)
Start(mode) ==
    [record  |-> <<[parent |-> 0, eng |-> 1]>>,
     cursor  |-> 1,
     mode    |-> mode,
     ended   |-> {},
     resumed |-> {},
     live    |-> mode = "play"]

Eng(v, i) == engine[v.record[i].eng]
MoveIn(eng, v, i) == eng[v.record[i].eng].move
MoveAt(v, i) == MoveIn(engine, v, i)
Children(v, i) == {j \in 1 .. Len(v.record) : v.record[j].parent = i}

\* The latest move of the main line, which follows each move's first continuation.
RECURSIVE LatestFrom(_, _)
LatestFrom(v, i) == IF Children(v, i) = {} THEN i ELSE LatestFrom(v, Min(Children(v, i)))
Latest(v) == LatestFrom(v, 1)

Ended(v) == v.ended # {}
EndNode(v) == (CHOOSE e \in v.ended : TRUE).node

\* phaseOf in src/game.mjs, line for line. PhaseIn takes the engine, so that GameTrace.tla can
\* apply it to the engine of the next state.
PhaseIn(eng, v) ==
    LET par == v.record[v.cursor].parent
    IN  IF Ended(v) /\ EndNode(v) = v.cursor THEN "over"
        ELSE IF v.cursor \in v.resumed THEN "playing"
        ELSE IF par = 0 \/ ~IsPass(MoveIn(eng, v, v.cursor)) THEN "playing"
        \* After play resumes, the passes before it don't count: scoring waits for two more.
        ELSE IF par \in v.resumed THEN "playing"
        ELSE IF IsPass(MoveIn(eng, v, par)) THEN "scoring"
        ELSE "playing"
Phase(v) == PhaseIn(engine, v)

\* notLive: play mode is a live game, changed only at the latest move of the main line.
Live(v) == v.mode = "review" \/ v.cursor = Latest(v)

\* notLatest: a game ends only at the latest move of its main line, in either mode, which is
\* where a file's single result (RE) belongs.
AtLatest(v) == v.cursor = Latest(v)

\* liveEnd: in review, a live game's latest move is play mode's to change, so moves tried out in
\* review never become part of the game.
LiveEnd(v) == v.mode = "review" /\ v.live /\ v.cursor = Latest(v)

\* The main line: the start, and each move's first continuation.
RECURSIVE MainFrom(_, _)
MainFrom(v, i) == IF Children(v, i) = {} THEN {i} ELSE {i} \cup MainFrom(v, Min(Children(v, i)))
MainLine(v) == MainFrom(v, 1)

\* resumePlay's guard in review: declining scoring on the main line changes the phase of the moves
\* after it, the latest one included, so a live game's main line is left alone.
LiveMain(v) == v.mode = "review" /\ v.live /\ v.cursor \in MainLine(v)

-----------------------------------------------------------------------------

Init ==
    /\ engine = <<EngineNode(0, NoMove, EmptyBoard, {}, "black")>>
    /\ \E m \in Modes : val = [h \in Holders |-> Start(m)]

Set(h, v) == val' = [val EXCEPT ![h] = v]

\* moved(): go to the engine node for the move, adding it to the record.
Moved(h, v, target) ==
    Set(h, [v EXCEPT !.record = Append(v.record, [parent |-> v.cursor, eng |-> target]),
                     !.cursor = Len(v.record) + 1])

\* The engine step: the engine's own continuation for this move if it has one (made by any
\* value), or a new engine node.
EngineStep(h, v, mv, after, ko) ==
    LET e     == v.record[v.cursor].eng
        known == {k \in 1 .. Len(engine) : engine[k].parent = e /\ engine[k].move = mv}
    IN  /\ Len(v.record) < MaxNodes
        /\ IF known # {}
           THEN /\ UNCHANGED engine
                /\ Moved(h, v, Min(known))
           ELSE /\ Len(engine) < MaxNodes
                /\ engine' = Append(engine, EngineNode(e, mv, after, ko, Opp(mv.color)))
                /\ Moved(h, v, Len(engine) + 1)

\* play() and pass(): the record's continuation for the move if it has one, or an engine step.
Move(h, mv, after, ko) ==
    LET v    == val[h]
        same == {j \in Children(v, v.cursor) : MoveAt(v, j) = mv}
    IN  IF same # {}
        THEN /\ Set(h, [v EXCEPT !.cursor = Min(same)])
             /\ UNCHANGED engine
        ELSE EngineStep(h, v, mv, after, ko)

Play(h, p) ==
    LET v == val[h]
        n == Eng(v, v.cursor)
    IN  /\ Live(v)
        /\ ~LiveEnd(v)
        /\ Phase(v) = "playing"
        /\ Refusal(n.board, n.ko, p, n.toPlay) = "ok"
        /\ Move(h, PlayMove(p, n.toPlay), After(n.board, p, n.toPlay), {n.board})

Pass(h) ==
    LET v == val[h]
        n == Eng(v, v.cursor)
    IN  /\ Live(v)
        /\ ~LiveEnd(v)
        /\ Phase(v) = "playing"
        /\ Move(h, PassMove(n.toPlay), n.board, {})

Resign(h) ==
    LET v == val[h]
    IN  /\ AtLatest(v)
        /\ ~LiveEnd(v)
        /\ Phase(v) # "over"
        /\ Set(h, [v EXCEPT !.ended = {[node |-> v.cursor, counted |-> FALSE]}])
        /\ UNCHANGED engine

AcceptScore(h) ==
    LET v == val[h]
    IN  /\ AtLatest(v)
        /\ ~LiveEnd(v)
        /\ Phase(v) = "scoring"
        /\ Set(h, [v EXCEPT !.ended = {[node |-> v.cursor, counted |-> TRUE]}])
        /\ UNCHANGED engine

\* Takes back a result (a counted one returns to scoring), or plays on after two passes.
ResumePlay(h) ==
    LET v == val[h]
    IN  /\ Live(v)
        /\ ~LiveMain(v)
        /\ \/ Phase(v) = "over" /\ Set(h, [v EXCEPT !.ended = {}])
           \/ Phase(v) = "scoring" /\ Set(h, [v EXCEPT !.resumed = @ \cup {v.cursor}])
        /\ UNCHANGED engine

GoToMove(h, i) ==
    /\ i # val[h].cursor
    /\ Set(h, [val[h] EXCEPT !.cursor = i])
    /\ UNCHANGED engine

\* Back to play goes to the latest move: the live game goes on from there, and the value is live.
SetMode(h, m) ==
    /\ m # val[h].mode
    /\ Set(h, [val[h] EXCEPT !.mode = m, !.cursor = IF m = "play" THEN Latest(val[h]) ELSE @,
                              !.live = @ \/ m = "play"])
    /\ UNCHANGED engine

\* g goes on from the value h holds; g's own value is dropped.
Fork(h, g) ==
    /\ val[g] # val[h]
    /\ val' = [val EXCEPT ![g] = val[h]]
    /\ UNCHANGED engine

Next ==
    \E h \in Holders :
        \/ \E p \in Points : Play(h, p)
        \/ Pass(h)
        \/ Resign(h)
        \/ AcceptScore(h)
        \/ ResumePlay(h)
        \/ \E i \in 1 .. Len(val[h].record) : GoToMove(h, i)
        \/ \E m \in Modes : SetMode(h, m)
        \/ \E g \in Holders \ {h} : Fork(h, g)

Spec == Init /\ [][Next]_vars

\* The callers are interchangeable, so TLC need only check one of each pair of mirror-image states.
CallerSymmetry == Permutations(Holders)

-----------------------------------------------------------------------------
(* Invariants *)

TypeOK ==
    /\ Len(engine) \in 1 .. MaxNodes
    /\ \A h \in Holders :
        /\ val[h].mode \in Modes
        /\ val[h].cursor \in 1 .. Len(val[h].record)
        /\ val[h].resumed \subseteq 1 .. Len(val[h].record)
        /\ Cardinality(val[h].ended) <= 1
        /\ val[h].live \in BOOLEAN

\* The engine is a tree: each node follows an earlier one, by the player to move there, and a
\* node's continuations are different moves.
EngineIsTree ==
    \A k \in 2 .. Len(engine) :
        /\ engine[k].parent \in 1 .. k - 1
        /\ engine[k].move.color = engine[engine[k].parent].toPlay
        /\ \A k2 \in 2 .. Len(engine) :
            (k2 # k /\ engine[k2].parent = engine[k].parent) => engine[k2].move # engine[k].move

\* No position any value reaches has a group without liberties.
EnginePositionsLegal ==
    \A k \in 1 .. Len(engine) : \A p \in Points :
        engine[k].board[p] # Empty => HasLiberty(engine[k].board, p)

\* "Move IDs are never reused within a game's history": in each value, each record node has its
\* own engine node, and the record's tree is the engine's tree. So an ID names one move, with
\* one parent, in every value that contains it.
IdsNameOneMove ==
    \A h \in Holders :
        LET v == val[h] IN
        /\ v.record[1] = [parent |-> 0, eng |-> 1]
        /\ \A i, j \in 1 .. Len(v.record) : i # j => v.record[i].eng # v.record[j].eng
        /\ \A i \in 2 .. Len(v.record) :
            /\ v.record[i].parent \in 1 .. i - 1
            /\ Eng(v, i).parent = v.record[v.record[i].parent].eng

\* Two values that share an ID agree on its parent's ID, however they got there.
SharedIdsAgree ==
    \A h, g \in Holders :
        \A i \in 2 .. Len(val[h].record), j \in 1 .. Len(val[g].record) :
            val[h].record[i].eng = val[g].record[j].eng =>
                /\ j > 1
                /\ val[h].record[val[h].record[i].parent].eng = val[g].record[val[g].record[j].parent].eng

\* play() never copies a continuation: a record node's children are different moves.
NoDuplicateContinuations ==
    \A h \in Holders :
        LET v == val[h] IN
        \A i \in 1 .. Len(v.record) : \A j, k \in Children(v, i) : j # k => MoveAt(v, j) # MoveAt(v, k)

\* Scoring follows a pass by each player, neither of them declined.
ScoringFollowsBothPasses ==
    \A h \in Holders :
        LET v == val[h]
            par == v.record[v.cursor].parent
        IN  Phase(v) = "scoring" =>
                /\ par > 1
                /\ IsPass(MoveAt(v, v.cursor)) /\ IsPass(MoveAt(v, par))
                /\ MoveAt(v, v.cursor).color # MoveAt(v, par).color
                /\ v.cursor \notin v.resumed /\ par \notin v.resumed

-----------------------------------------------------------------------------
(* Properties of steps *)

\* The engine only grows: an ID, once given, always names the same node.
EngineOnlyGrows ==
    [][Len(engine') >= Len(engine) /\ SubSeq(engine', 1, Len(engine)) = engine]_vars

\* Picked up from another caller, or derived from the value h held before.
ForkedTo(h) == \E g \in Holders \ {h} : val'[h] = val[g]

\* Every function returns a value whose record extends the one it was given: no edit drops a
\* move, so every ID a caller holds stays valid in later values.
ValuesKeepMoves ==
    [][\A h \in Holders :
        ForkedTo(h) \/
            /\ Len(val'[h].record) >= Len(val[h].record)
            /\ SubSeq(val'[h].record, 1, Len(val[h].record)) = val[h].record]_vars

\* In play mode, the record changes only by a move added after the latest move of the main line,
\* which then is the latest move.
LiveGamesExtendMainLine ==
    [][\A h \in Holders :
        (val[h].mode = "play" /\ val'[h].record # val[h].record /\ ~ForkedTo(h)) =>
            /\ Len(val'[h].record) = Len(val[h].record) + 1
            /\ val'[h].record[Len(val'[h].record)].parent = Latest(val[h])
            /\ Latest(val'[h]) = Len(val'[h].record)]_vars

\* The phase at a value's latest move.
LatestPhase(eng, v) == PhaseIn(eng, [v EXCEPT !.cursor = Latest(v)])

\* Review never changes a live game: its main line, its result and the phase at its latest move
\* stay as play mode left them.
ReviewKeepsLiveGame ==
    [][\A h \in Holders :
        (val[h].mode = "review" /\ val[h].live /\ ~ForkedTo(h)) =>
            /\ Latest(val'[h]) = Latest(val[h])
            /\ val'[h].ended = val[h].ended
            /\ LatestPhase(engine', val'[h]) = LatestPhase(engine, val[h])]_vars

-----------------------------------------------------------------------------
(* What TLC prints for each state of a trace (ALIAS in the .cfg files) *)

MoveText(m) ==
    LET who == IF m.color = "black" THEN "B" ELSE "W"
    IN  IF IsPass(m) THEN who \o " pass" ELSE who \o " " \o ToString(m.point)

\* The moves from the start to record node i.
RECURSIVE PathTo(_, _)
PathTo(v, i) == IF i = 1 THEN <<>> ELSE Append(PathTo(v, v.record[i].parent), MoveText(MoveAt(v, i)))

Alias ==
    [h \in Holders |->
        LET v == val[h] IN
        [mode     |-> v.mode,
         phase    |-> Phase(v),
         viewing  |-> PathTo(v, v.cursor),
         mainLine |-> PathTo(v, Latest(v)),
         result   |-> {[at |-> PathTo(v, e.node), counted |-> e.counted] : e \in v.ended},
         resumed  |-> {PathTo(v, i) : i \in v.resumed},
         ids      |-> [i \in 1 .. Len(v.record) |-> v.record[i].eng]]]

\* A game's result is at the latest move of its main line, where a file's result goes too.
ResultAtEndOfMainLine ==
    \A h \in Holders : Ended(val[h]) => EndNode(val[h]) = Latest(val[h])

\* A live game doesn't go on past its result: at the latest move of a game with a result, the
\* game is over. TLC found this broken before resign and acceptScore were limited to the latest
\* move: a result recorded at an earlier move in review mode let play mode carry on after it.
LiveGameStopsAtResult ==
    \A h \in Holders :
        LET v == val[h] IN
        (v.mode = "play" /\ Ended(v) /\ v.cursor = Latest(v)) => Phase(v) = "over"
=============================================================================

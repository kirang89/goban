------------------------------ MODULE Engine -------------------------------
(***************************************************************************)
(* One line of play under GoRules: every board play can reach, from an     *)
(* empty board, by placements and passes. The Lean model proves the first  *)
(* two invariants for every board size; here TLC checks them, and the ko   *)
(* one Lean doesn't state, by trying every line of play on a small board.  *)
(***************************************************************************)
EXTENDS GoRules, Sequences

CONSTANT MaxPlaced   \* bounds the search: stones placed by both players

VARIABLES
    board,       \* the position
    ko,          \* {} or {the board before the previous move}
    toPlay,
    prisoners,   \* stones each colour has captured
    placed,      \* ghost: stones each colour has placed, for the balance check
    recent       \* ghost: the last two actions, each [before |-> the board before it, pass |-> was it a pass]

vars == <<board, ko, toPlay, prisoners, placed, recent>>

Remember(isPass) == recent' = IF Len(recent) < 2 THEN Append(recent, [before |-> board, pass |-> isPass])
                              ELSE <<recent[2], [before |-> board, pass |-> isPass]>>

Init ==
    /\ board = EmptyBoard
    /\ ko = {}
    /\ toPlay = "black"
    /\ prisoners = [c \in Colors |-> 0]
    /\ placed = [c \in Colors |-> 0]
    /\ recent = <<>>

Play(p) ==
    /\ Refusal(board, ko, p, toPlay) = "ok"
    /\ board' = After(board, p, toPlay)
    /\ ko' = {board}
    /\ prisoners' = [prisoners EXCEPT ![toPlay] = @ + Cardinality(Captured(board, p, toPlay))]
    /\ placed' = [placed EXCEPT ![toPlay] = @ + 1]
    /\ toPlay' = Opp(toPlay)
    /\ Remember(FALSE)

\* A pass clears ko.
Pass ==
    /\ ko' = {}
    /\ toPlay' = Opp(toPlay)
    /\ UNCHANGED <<board, prisoners, placed>>
    /\ Remember(TRUE)

Next == Pass \/ \E p \in Points : Play(p)

Spec == Init /\ [][Next]_vars

Bounded == placed["black"] + placed["white"] <= MaxPlaced

-----------------------------------------------------------------------------

TypeOK ==
    /\ board \in [Points -> Colors \cup {Empty}]
    /\ toPlay \in Colors
    /\ ko \subseteq [Points -> Colors \cup {Empty}] /\ Cardinality(ko) <= 1

\* Lean: reachable_all_have_liberties.
EveryGroupHasLiberty ==
    \A p \in Points : board[p] # Empty => HasLiberty(board, p)

\* Lean: accepted_balance, summed over a whole game.
Balance ==
    \A c \in Colors : Cardinality(Stones(board, c)) = placed[c] - prisoners[Opp(c)]

\* Not in Lean: a move refused for ko would take back exactly one stone. Simple ko only
\* ever forbids a single-stone recapture, so it never forbids a capture of two or more.
KoIsSingleRecapture ==
    \A p \in Points : Refusal(board, ko, p, toPlay) = "ko" => Cardinality(Captured(board, p, toPlay)) = 1

\* Simple ko, stated without the engine's ko board: a placement never recreates the board from
\* before the previous move, unless that move was a pass.
NoImmediateRecapture ==
    (Len(recent) = 2 /\ ~recent[1].pass) => board # recent[1].before
=============================================================================

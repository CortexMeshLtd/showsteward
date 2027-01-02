Feature: What is kept about past giveaways

  @core @85/history-and-entrants @85/export-and-clear
  Scenario: A finished giveaway in History, in a file, and cleared
    Given it is "Tuesday 22 December 2026 20:00"
    And the giveaway "Elden Ring key" is running, with:
      | what                   | is                 |
      | Prize                  | =1+1               |
      | A channel point reward | Enter the giveaway |
    And these people are in the giveaway:
      | who        | how    |
      | Kettle_Kat | !join  |
      | Rookwood   | reward |
    And chance picks "Kettle_Kat" for "the draw"
    When I press "Draw a winner"
    And the draw lands on Kettle_Kat
    And I press "Accept the winner"
    Then the giveaway history has:
      | Date   | Prize | Entered | Winners    | Run by |
      | 22 Dec | =1+1  | 2       | Kettle_Kat | You    |
    When I press "Export entrants and winners"
    Then the file "giveaways.csv" has:
      | Date             | Prize | Twitch name | Twitch user id | How they entered     | Won |
      | 2026-12-22 20:00 | '=1+1 | Kettle_Kat  | Kettle_Kat's   | Chat command         | Yes |
      | 2026-12-22 20:00 | '=1+1 | Rookwood    | Rookwood's     | Channel point reward | No  |
    When I clear the giveaway history
    And ShowSteward restarts
    Then the giveaway history is empty
    And there is a giveaway "Elden Ring key"

  @core @viewers/giveaway-history-cancelled
  Scenario: A giveaway I cancelled is in History too
    Given Kettle_Kat has 500 Coins
    And the giveaway "Elden Ring key" is running, with:
      | what                 | is  |
      | Entering costs Coins | 100 |
    When Kettle_Kat says "!join" in chat
    And I press "Cancel the giveaway"
    Then the giveaway history has:
      | Prize          | What became of it                       |
      | Elden Ring key | Cancelled · 1 price in Coins given back |

  @core @viewers/giveaway-entrants-kept
  Scenario: Who entered is kept for the last 20 giveaways
    Given I have run 20 giveaways, each with 2 people in and Kettle_Kat as the winner
    When Kettle_Kat won the giveaway "Elden Ring key"
    Then the giveaway history has 21 giveaways, each with its prize, date, number and winner
    And who entered is kept for the newest 20 of them

  @screen @viewers/giveaway-history-passed-over
  Scenario Outline: Somebody I drew again for
    Given the giveaway history has:
      | Prize          | Winners  | Drawn before           |
      | Elden Ring key | Rookwood | Kettle_Kat, who <said> |
    When I open the Giveaways page
    And I choose "History"
    Then the list has:
      | Prize          | Winners                                        |
      | Elden Ring key | Rookwood · drawn again after Kettle_Kat <said> |

    Examples:
      | said            |
      | didn't answer   |
      | was passed over |

  @screen @85/stored-locally-and-files @viewers/giveaway-history-find
  Scenario: Finding somebody in History
    Given the giveaway history has:
      | Prize          | Winners    |
      | Elden Ring key | Kettle_Kat |
      | Sticker pack   | Rookwood   |
    When I open the Giveaways page
    And I choose "History"
    Then the page says "Stored locally on your computer, and we have no access to it."
    When I type "sticker" in "Find a prize or a winner"
    Then the list has:
      | Prize        |
      | Sticker pack |
    When I type "kettle" in "Find a prize or a winner"
    Then the list has:
      | Prize          |
      | Elden Ring key |
    When I type "zzz" in "Find a prize or a winner"
    Then the page says "Nothing in History matches “zzz”."

  @screen @viewers/giveaway-who-entered
  Scenario: Who entered a past giveaway, and clearing History
    Given the giveaway history has:
      | Prize          | Winners    | Who entered          |
      | Elden Ring key | Kettle_Kat | Rookwood, Kettle_Kat |
    When I open the Giveaways page
    And I choose "History"
    And I press "Who entered" on "Elden Ring key"
    Then the list "Who entered" has:
      | who        | how          | won |
      | Kettle_Kat | Chat command | Won |
      | Rookwood   | Chat command |     |
    When I type "rook" in "Find a name"
    Then the list "Who entered" has:
      | who      |
      | Rookwood |
    When I press "Close"
    And I press "Clear history…"
    Then I am asked "Clear the giveaway history?"
    And the question says "Your saved giveaways stay. This can't be undone."

  @screen @85/winner-on-viewer-card @viewers/viewers-who-won
  Scenario: What a viewer has won, on their card and on the Viewers page
    Given the giveaway history has:
      | Date   | Prize          | Winners    | Who entered          |
      | 22 Dec | Elden Ring key | Kettle_Kat | Kettle_Kat, Rookwood |
      | 15 Dec | Sticker pack   | SubSam     | Kettle_Kat, Rookwood |
    When I open the Viewers page
    And I choose "Won a giveaway"
    Then the list has:
      | Viewer     |
      | Kettle_Kat |
      | SubSam     |
    When I open Kettle_Kat's card
    Then Kettle_Kat's card has:
      | part | says                                         |
      | Won  | Elden Ring key, 22 Dec · entered 2 giveaways |
    When I open Rookwood's card
    Then Rookwood's card has:
      | part      | says                |
      | Giveaways | Entered 2 giveaways |
    And Rookwood's card has no "Won"

  @core @viewers/giveaway-names-stay-out-of-files
  Scenario Outline: Names stay out of the files I share
    Given Kettle_Kat won the giveaway "Elden Ring key"
    And Rookwood entered it too
    When I save a "<file>"
    Then the file "<file>" has:
      | what                    | is          |
      | Giveaways               | <giveaways> |
      | Who entered and who won | none        |

    Examples:
      | file           | giveaways                      |
      | set-up file    | Elden Ring key, as I set it up |
      | support bundle | Elden Ring key                 |

  @core @viewers/giveaway-viewer-forgotten
  Scenario: Deleting what is kept about a viewer
    Given Kettle_Kat won the giveaway "Elden Ring key"
    And Rookwood entered it too
    When I delete everything about Kettle_Kat
    Then Rookwood is in the giveaway history
    And Kettle_Kat isn't in the giveaway history

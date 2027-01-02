Feature: Giveaways in the mod view

  Background:
    Given ModMina is "Trusted" in my mod view
    And I have the giveaway "Elden Ring key"

  @core @85/mod-view-rows
  Scenario: What a Helper and a Trusted moderator can do in my mod view
    Given the giveaway "Elden Ring key" is open
    And Kettle_Kat is in the giveaway
    And ModMina is "Helper" in my mod view
    When ModMina opens my mod view
    Then ModMina can see "Kettle_Kat" in my mod view
    And ModMina can't see "Close entries" in my mod view
    When I make ModMina "Trusted" in my mod view
    And ModMina presses "Close entries" in my mod view
    Then Activity says "Entries closed for Elden Ring key: 1 entered · by ModMina (mod view)"
    When ModMina presses "Draw a winner" in my mod view
    And the draw lands
    Then Activity says "Drew Kettle_Kat from 1 in the draw · by ModMina (mod view)"
    When ModMina presses "Accept" in my mod view
    Then Activity says "Kettle_Kat won Elden Ring key · accepted by ModMina (mod view)"

  @core @modview/giveaway-drawn-again
  Scenario: A moderator opens a giveaway, reminds chat and draws again
    Given ModMina opened my mod view
    And chance picks "Kettle_Kat" for "the draw"
    When ModMina presses "Run" in my mod view
    Then Activity says "Giveaway opened: Elden Ring key · by ModMina (mod view)"
    When Kettle_Kat says "!join" in chat
    And Rookwood says "!join" in chat
    And ModMina presses "Send a reminder" in my mod view
    Then ShowSteward says "2 have entered for Elden Ring key. Type !join to join them: 5 minutes left." in chat
    And Activity says "ModMina sent a reminder for Elden Ring key"
    When ModMina presses "Close entries" in my mod view
    And ModMina presses "Draw a winner" in my mod view
    And the draw lands on Kettle_Kat
    And ModMina presses "Draw again" in my mod view
    And the draw lands on Rookwood
    Then Activity says "Drew again: Kettle_Kat was passed over · by ModMina (mod view)"

  @core @modview/giveaway-cancelled
  Scenario: A moderator cancels a giveaway, and what was spent goes back
    Given Kettle_Kat has 100 Coins
    And ModMina opened my mod view
    And the giveaway "Raid night" is running, with:
      | what                 | is  |
      | Entering costs Coins | 100 |
    When Kettle_Kat says "!join" in chat
    And ModMina presses "Cancel…" in my mod view
    Then ModMina is asked "Nobody wins. 100 Coins go back to 1 person"
    When ModMina answers "Keep it running"
    Then the giveaway "Raid night" is open
    And Kettle_Kat has 0 Coins
    When ModMina presses "Cancel…" in my mod view
    And ModMina answers "Cancel the giveaway"
    Then the giveaway "Raid night" is cancelled
    And Kettle_Kat has 100 Coins
    And Activity says "Giveaway cancelled: Raid night · 100 Coins to 1 person · by ModMina (mod view)"

  @core @modview/giveaway-picked-from-chat @modview/raffle-from-mod
  Scenario: A moderator picks somebody in chat, and starts a Coins raffle
    Given I am live
    And "Raffle" is on
    And these people are in my chat:
      | who        |
      | Kettle_Kat |
    And ModMina opened my mod view
    When ModMina presses "Pick someone in chat now" in my mod view
    And ModMina types "A shout-out" for the prize in my mod view
    And ModMina answers "Pick someone"
    And the draw lands on Kettle_Kat
    And ModMina presses "Accept" in my mod view
    Then Activity says "Kettle_Kat won A shout-out · accepted by ModMina (mod view)"
    When ModMina presses "Coins raffle" in my mod view
    Then ModMina is asked "A raffle for 1,000 Coins, open for 30 seconds."
    When ModMina answers "Start the raffle"
    Then a Coins raffle is open
    And ModMina can't press "Run"
    When 1 minute passes
    Then Activity says "Raffle started by ModMina (mod view)"

  @core @modview/giveaway-changed-and-undone
  Scenario: A moderator changes a giveaway of mine, and I undo it
    Given ModMina opened my mod view
    When ModMina changes the giveaway "Elden Ring key" in my mod view to have:
      | what  | is    |
      | Prize | A mug |
    Then the giveaway "Elden Ring key" has:
      | what  | is    |
      | Prize | A mug |
    When I undo 'ModMina changed the giveaway Elden Ring key: changed the prize to "A mug"'
    Then the giveaway "Elden Ring key" has:
      | what  | is             |
      | Prize | Elden Ring key |

  @core @85/mod-save-for-later
  Scenario: A giveaway made while ShowSteward was closed
    Given ModMina opened my mod view
    When I close ShowSteward
    And ModMina opens "Giveaways" in my mod view
    Then ModMina is told "Nobody can open or draw a giveaway until ShowSteward starts."
    And ModMina can't press "Run"
    When ModMina makes the giveaway "Raid night" in my mod view
    And I start ShowSteward
    Then there is a giveaway "Raid night"
    And Activity says "1 change ModMina prepared while ShowSteward was closed was made"

  @core @viewers/giveaway-mod-saved-both
  Scenario: We both changed the same giveaway
    Given while ShowSteward was closed, ModMina saved the prize "A mug" for "Elden Ring key" for later, from a copy made before I made it "A sticker"
    When I start ShowSteward
    Then I am asked which "Elden Ring key" to keep
    And the giveaway "Elden Ring key" has:
      | what  | is        |
      | Prize | A sticker |
    When I answer "Use ModMina's"
    Then the giveaway "Elden Ring key" has:
      | what  | is    |
      | Prize | A mug |

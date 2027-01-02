Feature: Setting up viewer points

  @screen @64/pages-and-starting-amounts @viewers/balances-nobody-yet
  Scenario: What viewers earn before I change anything
    Given I have just installed ShowSteward
    When I open the Viewer points page
    Then "Viewer points" is on
    And "Currency" says "Coins"
    And my settings are:
      | setting                  | is  |
      | Coins for watching       | 10  |
      | Minutes between watching | 5   |
      | Coins for chatting       | 2   |
      | Minutes between chatting | 5   |
      | Times as many            | 2   |
      | Coins for a follow       | 50  |
      | Coins for a sub          | 250 |
      | Coins for each gift sub  | 100 |
      | Coins for cheering       | 10  |
      | Coins for a raid         | 100 |
      | Coins for a donation     | 20  |
    And "Nobody earns" says "You, Nightbot, StreamElements"
    And the page says:
      | words                                           |
      | Nobody has any Coins yet                        |
      | Viewers start earning the next time you go live |
    And I can't press "Reset everyone"
    And I can press "Bring them from Firebot"

  @screen @64/amounts-saved @viewers/points-amount-not-possible
  Scenario Outline: An amount saves by itself, and one that can't be used doesn't
    Given I am on the Viewer points page
    When I type "15" in "Coins for watching"
    And <finish>
    Then "Coins for watching" is saved as "15"
    When I type "<wrong>" in "Minutes between watching"
    And I press the key "Enter"
    Then I am told "Write a number from 1 to 1,440."
    And "Minutes between watching" has the words "<wrong>"
    And "Minutes between watching" is saved as "5"

    Examples:
      | finish                                               | wrong |
      | I go to another page and come back                   | 0     |
      | I press the key "Enter"                              | 1441  |
      | I go to "Minutes between watching" with the keyboard | five  |

  @core @viewers/points-amounts-kept @viewers/points-kept-while-off
  Scenario: My amounts after a restart, and viewer points off and on again
    Given I am live
    And these people are in my chat:
      | who        |
      | Kettle_Kat |
    And Kettle_Kat has 50 Coins
    When I set "Watching" to "15 every 10 minutes"
    And ShowSteward restarts
    Then "Watching" is set to "15 every 10 minutes"
    When I turn off "Viewer points"
    And 10 minutes of my stream are counted
    And I turn on "Viewer points"
    Then Kettle_Kat has 50 Coins

  @screen @64/nobody-earns @viewers/points-nobody-bad-name @viewers/points-everyone-earns
  Scenario: Choosing who never earns
    Given I am on the Viewer points page
    When I press "Change" on "Nobody earns"
    And I turn off "You"
    And I type "nightbot, streamelements, my_other_bot" in "And these accounts"
    And I press "Save"
    Then "Nobody earns" says "Nightbot, StreamElements, my_other_bot"
    When I press "Change" on "Nobody earns"
    And I type "x!" in "And these accounts"
    Then the page says '"x!" isn't a Twitch name: letters, digits or _.'
    When I press "Cancel"
    Then "Nobody earns" says "Nightbot, StreamElements, my_other_bot"
    When I take every name off "Nobody earns"
    Then "Nobody earns" says "Everyone in chat earns"

  @screen @64/points-from-firebot @viewers/points-what-came-across
  Scenario: Points I brought from Firebot
    Given I brought Coins from Firebot on "12 December", with:
      | what     | is                |
      | Viewers  | 1482              |
      | Watching | 5 every 5 minutes |
    When I open the Viewer points page
    Then the page says:
      | words                                                                   |
      | Brought across from Firebot on 12 December                              |
      | 1,482 viewers' Coins, and watching as Firebot had it: 5 every 5 minutes |
    When I press "What came across"
    Then the page says:
      | words             |
      | From Firebot on   |
      | , from the Studio |
      | 1,482 viewers     |

  @screen @64/second-currency
  Scenario: Adding a second currency
    Given I am on the Viewer points page
    When I add the currency "Gems"
    Then I am told "Gems added. It earns nothing until you set it"
    And I can choose these for "Currency":
      | choice |
      | Coins  |
      | Gems   |
    When I add the currency "coins"
    Then I am told "You already have coins."

  @screen @viewers/currency-first-stays @viewers/currency-delete-asks
  Scenario: Deleting the second currency, and never the first
    Given I am on the Viewer points page
    When I add the currency "Gems"
    Then the page says "Nobody has any Gems yet"
    When I choose "Delete Gems" in the menu of "More about Gems"
    Then I am asked "Everyone's Gems go, with its earning and commands. This can't be undone."
    When I answer "Delete Gems"
    Then I am told "Gems deleted"
    When I press "More about Coins"
    Then I can't press "Delete Coins", as "The first currency can't be deleted."

  @core @viewers/currency-own-balances @viewers/currency-in-use @viewers/currency-deleted
  Scenario: Each currency is counted on its own, and one in use stays
    Given Kettle_Kat has 50 Coins
    And Kettle_Kat has 5 Gems
    And I changed the game "Slots" to have:
      | what    | is   |
      | Paid in | Gems |
    And I have the command "!hype", with:
      | what         | is       |
      | Costs points | 100 Gems |
    When I give Kettle_Kat 10 Gems
    Then Kettle_Kat has 15 Gems
    And Kettle_Kat has 50 Coins
    When I delete the currency "Gems"
    Then I am told "Gems is used by Slots, !hype. Change those to another currency first."
    And Kettle_Kat has 15 Gems
    When I change the game "Slots" to have:
      | what    | is    |
      | Paid in | Coins |
    And I delete the command "!hype"
    And I delete the currency "Gems"
    Then my currencies are "Coins"
    And Kettle_Kat has 50 Coins

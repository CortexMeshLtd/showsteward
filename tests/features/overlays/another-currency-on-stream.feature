Feature: A second currency on the overlay

  Background:
    Given my viewer points are called "Coins"
    And I have the currency "Gems"

  @screen @65/currency-on-leaderboard
  Scenario: The Leaderboard shows another currency, and its title follows unless I wrote my own or emptied it
    Given I have the settings of the widget "Leaderboard" open
    When I choose "Gems" for "Currency"
    Then "Title" has the words "Top Gems"
    And the preview shows "Top Gems"
    And "Balances" says "everyone's Gems"
    And I can press "Viewer points" on "Balances"
    When I choose "Coins" for "Currency"
    Then "Title" has the words "Top Coins"
    When I choose "Gems" for "Currency"
    And I type "The rich" in "Title"
    And I choose "Coins" for "Currency"
    Then "Title" has the words "The rich"
    When I type "" in "Title"
    And I go to another page and come back
    Then "Title" is empty
    And the preview doesn't show "Top Coins"

  @screen @65/heist-in-gems
  Scenario: A heist played in Gems says Gems everywhere
    Given the viewer game "Heist" is played in "Gems"
    And I have the widget "Heist card"
    And I have the rule "Big one", with:
      | what         | is                                      |
      | When it runs | A heist crew takes home a big win       |
      | Check        | The number of Gems won is 5,000 or more |
    When I open the settings of the widget "Heist card"
    Then the page says "the Gems in"
    When I press "Look closer"
    Then the page says "no Gems move"
    And the preview shows "1,700 Gems in"
    When I open the Alerts page
    Then the page says "A heist crew takes home 5,000 Gems or more"
    When I open the big heist alert
    Then the page says:
      | words                                                                                                   |
      | Plays when a heist crew takes home a lot of Gems between them, after the heist card shows who got away. |
      | Gems taken home                                                                                         |
    When I open the rule "Big one"
    Then the page says "The number of Gems won is 5,000 or more"

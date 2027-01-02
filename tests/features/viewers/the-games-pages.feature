Feature: The pages for points, games, wheels and giveaways

  @screen @viewers/points-in-the-studio @viewers/wheels-in-the-studio @viewers/giveaways-in-the-studio
  Scenario: Where I find them
    When I open the Studio
    Then in the Studio's menu, "Viewers" is under "Viewers and games"
    And in the Studio's menu, "Viewer points" is under "Viewers and games" and after "Viewers"
    And in the Studio's menu, "Games" is under "Viewers and games" and after "Viewer points"
    And in the Studio's menu, "Wheels" is under "Viewers and games" and after "Games"
    And in the Studio's menu, "Giveaways" is under "Viewers and games" and after "Wheels"

  @screen @58/narrow-keyboard-screen-reader @64/small-light-and-tab @85/small-window-larger-text
  Scenario Outline: They fit every window, with larger text and in both looks
    Given my settings are:
      | setting   | is      |
      | Text size | 125%    |
      | Theme     | <theme> |
    And I have the wheel "Forfeits"
    And I have the giveaway "Elden Ring key"
    When I open the Studio
    Then these pages fit in every size of window:
      | page                          |
      | Viewer points                 |
      | Games                         |
      | Wheels                        |
      | the wheel "Forfeits"          |
      | Giveaways                     |
      | the giveaway "Elden Ring key" |
      | the giveaways' History        |
      | the giveaways' Settings       |

    Examples:
      | theme |
      | Light |
      | Dark  |

  @screen @viewers/points-by-keyboard @viewers/wheel-by-keyboard
  Scenario Outline: Using them without a mouse
    Given I have the wheel "Forfeits"
    When I open the <page> page
    Then the keyboard reaches everything on the page
    And a screen reader can name everything on the page

    Examples:
      | page          |
      | Viewer points |
      | Games         |
      | Wheels        |

  @screen @64/nobody-yet-and-off @viewers/points-page-off @viewers/games-points-off @viewers/command-price-points-off @viewers/viewer-card-points-off
  Scenario: Every page says when viewer points are off
    Given Kettle_Kat has 500 Coins
    And I have the command "!hype"
    When I open the Viewer points page
    And I turn off "Viewer points"
    Then the page says:
      | words                     |
      | Viewer points are off     |
      | Nobody earns              |
      | Everyone's Coins are kept |
    When I open the Games page
    Then the page says "Games don't run until they're on again."
    When I open the command "!hype"
    And I open "When it runs"
    Then I can't press "Costs points", as "Viewer points are off"
    When I open Kettle_Kat's card
    Then Kettle_Kat's card has no "Coins"

  @screen @viewers/giveaway-reward-not-affiliate @viewers/giveaway-price-needs-points
  Scenario: What needs channel points or viewer points first
    Given my channel isn't an Affiliate
    And "Viewer points" is off
    And I have the giveaway "Elden Ring key"
    And I have the wheel "Forfeits"
    When I open the giveaway "Elden Ring key"
    Then I can't turn on "A channel point reward", as "Twitch gives channel points to Affiliates and Partners only."
    And I can't turn on "Entering costs Coins", as "Viewer points are off."
    When I open the wheel "Forfeits"
    And I turn on "A channel point reward"
    Then the page says "Channel point rewards need Twitch Affiliate or Partner."

  @screen @viewers/wheel-no-rewards
  Scenario: A wheel's reward, when I have made none yet
    Given my channel is an Affiliate
    And I have no channel rewards
    And I have the wheel "Forfeits" open
    When I turn on "A channel point reward"
    Then the page says "Your channel has no channel point rewards yet. Make one on the Channel rewards page first."

  @screen @viewers/giveaways-full @viewers/currencies-full
  Scenario: As many giveaways and currencies as I can have
    Given I have 50 giveaways
    And I have 10 currencies
    When I open the Giveaways page
    Then I can't press "New giveaway", as "You can have 50 giveaways. Delete one first."
    When I open the Viewer points page
    Then the page has no "Add a currency"

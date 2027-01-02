Feature: My stream at a glance in the top bar

  @screen @show/live-numbers-in-order
  Scenario: The top bar and the title bar, offline and then live
    Given I am signed in to Twitch as "comedymonkey"
    And my channel is an Affiliate
    And my category is "Minecraft"
    And my numbers on Twitch are:
      | what       | is   |
      | In chat    | 96   |
      | Followers  | 4812 |
      | Subs       | 97   |
      | Sub points | 110  |
    When the dashboard is 1920 by 1080
    Then the title bar says "comedymonkey · Minecraft"
    And the dashboard says "Offline"
    And the top bar has, from left to right:
      | what            |
      | 96 in chat      |
      | 4,812 followers |
      | 97 subs         |
      | 110 sub points  |
      | Stream info     |
      | Health pill     |
      | Windows         |
      | Edit layout     |
    When my category is emptied
    Then the title bar says "comedymonkey"
    And the Activity panel says "Category taken off"
    When my stream starts
    And 61 seconds pass
    And 128 people are watching
    Then the top bar has, from left to right:
      | what            |
      | LIVE 0:02:01    |
      | 128 viewers     |
      | 96 in chat      |
      | 4,812 followers |
      | 97 subs         |
      | 110 sub points  |
      | Stream info     |
      | No ad scheduled |
      | Health pill     |
      | Windows         |
      | Edit layout     |
    When 1 second passes
    Then the dashboard says "LIVE 0:02:02"

  @screen @show/no-subs-or-ads-without-affiliate
  Scenario: What a channel hasn't got is left out, and the health pill opens Connections
    Given my channel isn't an Affiliate
    And my numbers on Twitch are:
      | what      | is   |
      | Viewers   | 128  |
      | In chat   | 96   |
      | Followers | 4812 |
    And I have been live for 5 minutes
    When I open the dashboard
    Then the top bar has, from left to right:
      | what            |
      | LIVE 0:05:00    |
      | 128 viewers     |
      | 96 in chat      |
      | 4,812 followers |
      | Stream info     |
      | Health pill     |
      | Windows         |
      | Edit layout     |
    And the page doesn't say "Affiliate"
    When I press "Connections: what ShowSteward is connected to"
    Then "Connections" opens
    When I press the key "Esc"
    Then "Connections" closes

  @screen @show/unknown-number-left-out
  Scenario: A number Twitch won't give is left out, not shown as nought
    Given I am live
    And my numbers on Twitch are:
      | what      | is       |
      | Viewers   | 128      |
      | Followers | not said |
    When I open the dashboard
    Then the dashboard says "128 viewers"
    And the dashboard doesn't say "followers"

  @core @1a/title-bar-live-numbers
  Scenario: A new follower or sub counts at once, and each tier has its own points
    Given my numbers on Twitch are:
      | what       | is   |
      | Followers  | 4812 |
      | Subs       | 97   |
      | Sub points | 110  |
    When Kettle_Kat follows me
    And SubSam subscribes at tier 1
    Then my numbers on Twitch are:
      | what       | is   |
      | Followers  | 4813 |
      | Subs       | 98   |
      | Sub points | 111  |
    When VipVera subscribes at tier 2
    Then my numbers on Twitch are:
      | what       | is   |
      | Followers  | 4813 |
      | Subs       | 99   |
      | Sub points | 113  |
    When Rookwood subscribes at tier 3
    Then my numbers on Twitch are:
      | what       | is   |
      | Followers  | 4813 |
      | Subs       | 100  |
      | Sub points | 119  |

  @core @show/viewers-asked-every-minute
  Scenario: My numbers keep up through a lost connection and the end of my stream
    Given I am live
    And my numbers on Twitch are:
      | what      | is   |
      | Viewers   | 128  |
      | Followers | 4812 |
    When 140 people are watching
    And 1 minute passes
    Then my numbers on Twitch are:
      | what      | is   |
      | Viewers   | 140  |
      | Followers | 4812 |
    When my internet goes off
    And 3 people follow me within 1 minute
    And my internet comes back
    Then my numbers on Twitch are:
      | what      | is   |
      | Viewers   | 140  |
      | Followers | 4815 |
    When my stream ends
    Then my numbers on Twitch are:
      | what      | is   |
      | Viewers   | none |
      | Followers | 4815 |

  @core @33/live-chip-follows-stream
  Scenario: Twitch being away or wrong once never ends my stream
    Given I am live
    And I have the rule "Bye", with:
      | what | is               |
      | When | My stream ends   |
      | Does | Say "Bye!" in chat |
    When Twitch can't be reached
    And 5 minutes pass
    Then I am live
    And the rule "Bye" doesn't run
    When Twitch says once that I am not live
    And Twitch answers again
    And 2 minutes pass
    Then I am live
    And the rule "Bye" doesn't run

  @core @show/opened-in-the-middle-of-a-stream
  Scenario: Opened in the middle of a stream, ShowSteward knows how long I have been live
    Given I have the rule "Hello", with:
      | what | is                   |
      | When | My stream starts     |
      | Does | Say "Hello!" in chat |
    When I close ShowSteward
    And my stream starts
    And 40 minutes pass
    And I start ShowSteward
    Then I have been live for 40 minutes
    And the rule "Hello" doesn't run

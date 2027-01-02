Feature: My sub points

  @screen @77/sub-points
  Scenario: The top bar says how many sub points I have, in a narrow window too
    Given my channel is an Affiliate
    And I am live
    And 128 people are watching
    And I have 96 subs
    And I have 112 sub points
    When the dashboard is 1920 by 1080
    And I point at "112 sub points"
    Then the page says "each Tier 1 sub counts 1, Tier 2 counts 2 and Tier 3 counts 6"
    When the dashboard is as small as it goes
    And I point at "128 viewers"
    Then the page says "96 subs, 112 sub points"

  @screen @commands/one-sub-point
  Scenario: One is said as one
    Given my channel is an Affiliate
    And I am live
    And I have 1 sub
    And I have 1 sub point
    When the dashboard is 1920 by 1080
    Then the dashboard says "1 sub point"
    And the page doesn't say "1 sub points"

  @screen @commands/no-sub-points-without-affiliate
  Scenario: Without Affiliate, the top bar doesn't mention sub points
    Given my channel isn't an Affiliate
    And I am live
    And 128 people are watching
    And I have 4812 followers
    When the dashboard is 1920 by 1080
    Then the dashboard says "128 viewers"
    And the dashboard says "4,812 followers"
    And the dashboard doesn't say "sub point"
    And the dashboard doesn't say "subs"

  @by-hand @to-build @commands/sub-points-as-on-twitch
  Scenario: The number is Twitch's own
    Given I am signed in to Twitch as an Affiliate
    When I compare it with the sub points Twitch shows me
    Then they are the same

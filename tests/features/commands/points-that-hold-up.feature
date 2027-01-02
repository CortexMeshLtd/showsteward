Feature: Viewer points that hold up

  @screen @77/points-per-channel
  Scenario: I have never signed in to a channel
    Given I have never signed in to a channel
    When I open the Viewer points page
    Then the page says "You're not signed in to Twitch"
    And the page says "These balances go with the first channel you sign in to."
    And I can press "Sign in"

  @core @commands/first-channel-takes-the-balances
  Scenario: The first channel I sign in to takes the balances and the quotes, and each other one has its own
    Given I have never signed in to a channel
    And Kettle_Kat has 100 Coins
    And I have the quotes "1, 2, 3"
    When I sign in to Twitch as "Comedymonkey"
    Then Kettle_Kat has 100 Coins
    And I have the quotes "1, 2, 3"
    When I sign in to Twitch as "OtherStreamer"
    Then I have 0 quotes
    And Kettle_Kat has 0 Coins
    When I add the quote "Tea first."
    Then the quote "1" has:
      | what      | is         |
      | The words | Tea first. |
    When I sign in to Twitch as "Comedymonkey"
    Then my quotes are in the order "3, 2, 1"
    And Kettle_Kat has 100 Coins

  @screen @77/points-hold-up
  Scenario: Undo says it is working
    Given I have reset everyone's Coins
    And I am on the Viewer points page
    When I press "Undo" 2 times, quickly
    Then ShowSteward is asked only once to "Undo the reset"
    And the page says "Undoing…"
    When ShowSteward says it is done
    Then the page doesn't say "Undoing…"

  @core @commands/points-for-somebody-new
  Scenario: A mod gives points to somebody who has never chatted
    Given my viewer points are called "Coins"
    And NewHere has never chatted
    When ModMina says "!addpoints @NewHere 10" in chat
    Then NewHere has 10 Coins

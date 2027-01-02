Feature: Twitch's own charity campaigns

  @core @donations/twitch-charity-one-alert
  Scenario: A campaign on Twitch, from its start to its end
    Given Twitch charity is connected
    And I follow nothing on Twitch charity
    When "Cats in hats" starts on Twitch charity
    And "Cats in hats" is at "£50 of £200"
    Then I follow "Cats in hats" on Twitch charity
    When Kettle_Kat donates £25.00 on Twitch charity
    Then Kettle_Kat's donation alert plays with "£25.00"
    And 1 alert plays
    And "Cats in hats" is at "£75 of £200"
    When "Cats in hats" ends on Twitch charity
    Then I follow nothing on Twitch charity
    And Twitch charity is connected

  @core @donations/twitch-charity-while-away @donations/twitch-charity-other-channel
  Scenario: Donations made while Twitch or ShowSteward was away only move the total, and another channel has its own
    Given I follow "Cats in hats" on Twitch charity
    And "Cats in hats" is at "£50 of £200"
    When Twitch can't be reached
    And Kettle_Kat donates £25.00 on Twitch charity
    And Twitch answers again
    Then "Cats in hats" is at "£75 of £200"
    And no alert plays
    When I close ShowSteward
    And Rookwood donates £5.00 on Twitch charity
    And I start ShowSteward
    Then "Cats in hats" is at "£80 of £200"
    And no alert plays
    When I sign in to Twitch as "OtherStreamer"
    Then I follow nothing on Twitch charity

  @core @donations/twitch-charity-stays-off
  Scenario: It stays off once I disconnect it
    Given Twitch charity is connected
    When I disconnect Twitch charity
    And ShowSteward restarts
    Then Twitch charity isn't connected

  @screen @44/twitch-charity-states
  Scenario: The Twitch charity page, from one permission to connecting again
    Given Twitch has not let ShowSteward "Twitch charity"
    And I am on the Twitch charity page
    When I press "Allow it on Twitch"
    And I answer "Ask Twitch"
    Then ShowSteward is asked to "Allow on Twitch", with:
      | what       | is             |
      | Permission | Twitch charity |
    When I let ShowSteward "Twitch charity" on Twitch
    And I press "Carry on"
    Then the page says "No charity campaign is running on Twitch"
    When "Cats in hats" starts on Twitch charity
    And "Cats in hats" is at "£50 of £200"
    Then the page says:
      | words                       |
      | Running on your channel now |
      | £50.00 of £200.00           |
    When I press "Disconnect"
    And I answer "Disconnect"
    Then the page says "Not connected"
    When I press "Connect"
    Then the page says "Connected"
    And I am not asked anything

  @screen @donations/twitch-charity-starts-there
  Scenario: A campaign is started on Twitch, and its page there is one press away
    Given Twitch charity is connected
    And I follow nothing on Twitch charity
    When I open the Twitch charity page
    And I press "Charity on Twitch"
    Then "dashboard.twitch.tv" opens in my browser

  @by-hand @42/twitch-charity @to-build
  Scenario: A real charity campaign on my channel
    Given a real charity campaign is running on my channel
    And I allowed "Twitch charity" in the Twitch permissions
    When somebody donates to it
    Then one alert plays, not two
    And the total in ShowSteward moves on

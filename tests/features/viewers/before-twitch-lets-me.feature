Feature: Rewards, polls and viewers before Twitch lets me

  @screen @9b/rewards-without-twitch @9b/set-per-reward-link
  Scenario: Two ways to my channel rewards, before Twitch is connected
    Given I am not signed in to Twitch
    When I open the Channel rewards page
    Then "Channel rewards" is chosen
    And the page says "Connect Twitch to see your rewards"
    And I can press "Try again"
    And I can't press "New reward"
    When I open the Alerts page
    And I press "Channel reward"
    And I press "Set per reward"
    Then the Channel rewards page opens
    And no other window opens

  @screen @9j/card-without-twitch
  Scenario: What my dashboard says before Twitch is connected
    Given I am not signed in to Twitch
    When I add the panel "Poll and prediction"
    Then the Poll and prediction panel says "Connect Twitch to run polls and predictions"
    And I can't press "Start a poll"
    And I can't press "Start a prediction"
    When I add the panel "Reward requests"
    Then the Reward requests panel says "Connect Twitch to see reward requests."

  @screen @viewers/another-channel-empties-the-list
  Scenario: Another channel's list is there as soon as I sign in to it
    Given I am signed in to Twitch
    And Kettle_Kat is on the Viewers page
    And I am on the Viewers page
    When I sign in to Twitch as "OtherStreamer"
    Then the page says "Everyone in your chat will show here"
    And "Kettle_Kat" isn't in the list

  @screen @60/nobody-yet
  Scenario: The Viewers page before anybody has been in my chat
    Given I am not signed in to Twitch
    When I open the Viewers page
    Then the page says "Sign in to Twitch on the Twitch page, and ShowSteward starts counting with your next stream."
    When I sign in to Twitch as "MyChannel"
    And I open the Viewers page
    Then the page says:
      | words                                                                                                                        |
      | Everyone in your chat will show here                                                                                         |
      | ShowSteward starts counting with your next stream: who is in your chat, how long they watch and how many messages they send. |

  @screen @9b/not-an-affiliate
  Scenario: My channel gets channel points
    Given I am signed in to Twitch
    And my channel isn't an Affiliate
    And it is "20:31"
    When I open the Channel rewards page
    Then the page says "Channel points aren't switched on for your channel yet"
    And I can press:
      | button                            |
      | See how Affiliate works on Twitch |
      | Check again now                   |
      | Open Commands                     |
      | Open Alerts                       |
      | Open Automation                   |
    When I press "Check again now"
    Then I am told "Not yet: Twitch has not switched on channel points for your channel."
    And the page says "Last checked today at 20:31."
    When my channel becomes an Affiliate
    And I press "Check again now"
    Then I am told "Channel points are on"

  @screen @viewers/check-channel-points-again
  Scenario: Twitch doesn't answer when I check again for channel points
    Given I am signed in to Twitch
    And my channel isn't an Affiliate
    And I am on the Channel rewards page
    When Twitch can't be reached
    And I press "Check again now"
    Then I am told "Could not check"
    And the page says "Twitch did not answer"
    When Twitch answers again
    Then the page says "Channel points aren't switched on for your channel yet"

  @screen @9j/not-an-affiliate
  Scenario: Polls and predictions are only for Affiliates and Partners
    Given I am signed in to Twitch
    And my channel isn't an Affiliate
    And the Poll and prediction panel is on my dashboard
    And these widgets are on my overlay:
      | widget     |
      | Poll       |
      | Prediction |
    When I open the dashboard
    Then the Poll and prediction panel says "Twitch only lets Affiliates and Partners run polls and predictions."
    And I can press "Learn more"
    When I open the layout "Main"
    And I choose "Poll"
    Then the page says "Polls and predictions are for Affiliates and Partners"
    And I can change:
      | setting            |
      | Show the time left |
    When I choose "Prediction"
    Then the page says "Polls and predictions are for Affiliates and Partners"
    And I can change:
      | setting                      |
      | Show the time until it locks |

  @screen @viewers/rewards-need-permission
  Scenario: ShowSteward isn't allowed to change my rewards yet
    Given I am signed in to Twitch
    And I have the channel reward "Hydrate!"
    And Twitch has not let ShowSteward "Manage your channel point rewards"
    When I open the Channel rewards page
    Then the page says "ShowSteward needs Twitch's permission to make and change rewards"
    And I can press "Allow on Twitch"
    And "Hydrate!" is in the list

  @screen @9j/first-poll-asks-permission
  Scenario: The first poll asks for Twitch's permission
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Polls and predictions"
    And the Poll and prediction panel is on my dashboard
    And I am writing the poll "Where next?", with "Castle" and "Dome"
    When I press "Start poll"
    Then I am asked "ShowSteward needs permission to run polls and predictions"
    And I can press:
      | button     |
      | Ask Twitch |
      | Not now    |
    When I let ShowSteward "Polls and predictions" on Twitch
    Then I am asked "Done. ShowSteward can run polls and predictions"
    When I press "Carry on"
    Then on Twitch, "Where next?" is "running"

  @screen @viewers/live-widgets-permission
  Scenario: My overlay says which permission is missing
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Polls and predictions"
    And Twitch has not let ShowSteward "Hype trains"
    And I have the layout "Main" open
    And these widgets are on my overlay:
      | widget         |
      | Poll           |
      | Prediction     |
      | Hype train bar |
    When I choose "Poll"
    Then the page says "ShowSteward can't see your polls yet"
    And I can press "Allow it on Twitch"
    When I choose "Hype train bar"
    Then the page says "ShowSteward can't see hype trains yet"
    And I can press "Allow it on Twitch"
    When I choose "Prediction"
    Then the page says "ShowSteward can't see your polls yet"
    And I can press "Allow it on Twitch"

  @core @viewers/old-poll-stays-away
  Scenario: Old polls don't come on stream, and another channel doesn't see them
    Given I am signed in to Twitch
    And Twitch has not let ShowSteward "Polls and predictions"
    And the poll "Where do we build next?" ended yesterday
    And these widgets are on my overlay:
      | widget |
      | Poll   |
    When I let ShowSteward "Polls and predictions" on Twitch
    Then nothing shows on stream
    And the poll "Where do we build next?" is "ended" on my dashboard
    When I sign in to Twitch as "OtherStreamer"
    Then no poll is on my dashboard

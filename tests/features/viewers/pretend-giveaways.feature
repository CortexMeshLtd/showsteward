Feature: Trying a giveaway before it is real

  @core @85/try-it-pretend
  Scenario: Trying it with pretend entrants touches nothing real
    Given "Giveaway" is in the layout on air
    And Kettle_Kat has 500 Coins
    And I have the giveaway "Elden Ring key", with:
      | what                   | is                 |
      | Entering costs Coins   | 100                |
      | A channel point reward | Enter the giveaway |
    When I press "Try it with pretend entrants"
    And 10 seconds pass
    Then pretend people are in the giveaway
    And viewers see "Elden Ring key"
    And nothing is said in chat
    And nothing is sent to Twitch
    When Kettle_Kat says "!join" in chat
    Then Kettle_Kat isn't in the giveaway
    And Kettle_Kat has 500 Coins
    When I press "Draw a winner"
    And the draw lands
    And I press "Accept the winner"
    Then the giveaway history is empty
    And nothing is said in chat
    And nothing is sent to Twitch

  @core @viewers/giveaway-try-reminder
  Scenario: A reminder for a pretend one says nothing in chat
    Given I have the giveaway "Elden Ring key"
    When I press "Try it with pretend entrants"
    And I press "Send a reminder now"
    Then I am told "A pretend giveaway says nothing in chat."
    And nothing is said in chat

  @core @85/rehearsal-giveaway-pretend
  Scenario: A giveaway in a rehearsal, in History as pretend
    Given I have the giveaway "Elden Ring key"
    And I started a rehearsal
    When I run the giveaway "Elden Ring key"
    And 10 seconds pass
    Then pretend people are in the giveaway
    And nothing is said in chat
    When I say "!join" in chat
    Then the giveaway lists my own account as "not let in: always left out"
    When I press "Draw a winner"
    And the draw lands
    And I press "Accept the winner"
    Then the giveaway history has:
      | Prize          | Run     |
      | Elden Ring key | pretend |
    And nobody's card says they won
    And nothing is said in chat
    When I run the giveaway "Elden Ring key"
    And I end the rehearsal
    Then the giveaway "Elden Ring key" is cancelled
    And nothing is said in chat

  @core @viewers/pick-in-a-rehearsal
  Scenario: Picking someone in chat in a rehearsal never picks a real viewer
    Given I started a rehearsal
    And Kettle_Kat is watching
    When I press "Pick someone in chat now"
    And the draw lands
    Then a pretend viewer is drawn
    And nothing is said in chat

  @screen @viewers/giveaway-try-from-settings
  Scenario: Trying one from the Settings tab
    Given I have the giveaway "Elden Ring key"
    And the Giveaway panel is on my dashboard
    When I open the Giveaways page
    And I choose "Settings"
    And I press "Try it"
    Then ShowSteward is asked to "Try a giveaway", with:
      | what     | is             |
      | Giveaway | Elden Ring key |
    And the dashboard opens
    And the Giveaway panel says "Pretend entrants: nothing is said in chat, no Coins move and Twitch isn't asked."

  @screen @viewers/giveaway-try-needs-one
  Scenario: Trying one before I have made any
    Given I have no giveaways
    When I open the Giveaways page
    And I choose "Settings"
    Then I can't press "Try it", as "Make a giveaway first."

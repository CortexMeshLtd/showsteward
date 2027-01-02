Feature: Setup asks what I would like on my stream

  @screen @setup/what-is-ticked-at-first @setup/nothing-to-come-from @setup/choices-wait-for-continue @setup/what-i-want-not-saved @setup/what-i-want-kept-on-back
  Scenario: I choose what I would like, and setup asks about nothing else
    Given I have just installed ShowSteward
    And there is no other app to bring settings from
    When I press "Set up ShowSteward"
    Then setup is at "What would you like on your stream?"
    And the page has 12 cards, and only these are on:
      | card                |
      | Music               |
      | Sound mixer         |
      | Sounds and voices   |
      | Safe and in control |
    When I turn off "Music"
    And I turn on "Games and prizes"
    Then ShowSteward isn't asked to do anything
    When my disk is full
    And I press "Continue"
    Then I am told "Not saved: your disk is full"
    And "Games and prizes" is on
    When my disk has room again
    And I press "Continue"
    And I press "Back"
    Then "Games and prizes" is on
    And "Music" is off

  @screen @setup/finish-leaves-out-music
  Scenario: Finish doesn't ask about what I left out
    Given "Music" isn't in my menu
    And "Donations" isn't in my menu
    When I come to the Finish page
    Then the page has no "Music"
    And the page has no "Donations"
    And the page has no "Play"

  @core @92/pick-in-setup @setup/steps-follow-my-choices
  Scenario: Each choice adds or takes a step, and its pages in the menu
    Given I have just installed ShowSteward
    When I choose in setup:
      | card      | switched |
      | Donations | on       |
    Then setup asks about "Twitch, OBS, Theme, Alerts, Commands, Chat, Music, Donations"
    When I choose in setup:
      | card                | switched |
      | Donations           | off      |
      | Safe and in control | off      |
    Then setup asks about "Twitch, OBS, Theme, Alerts, Commands, Music"
    When I choose in setup:
      | card                | switched |
      | Safe and in control | on       |
    Then setup asks about "Twitch, OBS, Theme, Alerts, Commands, Chat, Music"
    When I choose in setup:
      | card             | switched |
      | Music            | off      |
      | Games and prizes | on       |
    Then setup asks about "Twitch, OBS, Theme, Alerts, Commands, Chat"
    And these are in my menu:
      | page          |
      | Wheels        |
      | Games         |
      | Giveaways     |
      | Viewer points |
    And "Music" isn't in my menu

  @core @setup/done-steps-are-never-left-out
  Scenario: A step I already did still counts when I no longer want it
    Given I have done the Music step
    When I choose in setup:
      | card  | switched |
      | Music | off      |
    Then the Music step is done
    And setup asks about "Twitch, OBS, Theme, Alerts, Commands, Chat, Music"

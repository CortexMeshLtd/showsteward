Feature: The family friendly question in setup

  @screen @51/setup-step-as-drawn
  Scenario Outline: The question comes after the commands, and No needs nothing more
    Given I am not signed in to Twitch
    And "Donations" is <switched>
    And setup is at "Commands"
    When I press "Skip this step"
    Then the page says "Is your stream family friendly?"
    And the page says "<step>"
    And "Yes, keep it clean" is chosen
    And "Strong and everyday" is chosen
    And the page says "Twitch isn't connected yet. Covering starts now, and the rest as soon as it is."
    When I choose "No, leave chat as it is"
    Then the page doesn't say "How strict about swearing?"
    When I press the key "Up"
    Then "Yes, keep it clean" is chosen
    And the page says "How strict about swearing?"
    When setup is as small as it goes
    Then nothing is cut off
    And "Continue" is in view

    Examples:
      | switched | step               |
      | on       | Step 6 of 8 · Chat |
      | off      | Step 6 of 7 · Chat |

  @screen @51/no-after-yes @chat/back-shows-my-answer
  Scenario: Going back shows my answer, and says what changing it does
    Given setup is at "Chat"
    When I choose "No, leave chat as it is"
    And I press "Continue"
    And I press "Back"
    Then "No, leave chat as it is" is chosen
    When I choose "Yes, keep it clean"
    And I choose 'Everything, "damn" too' for "How strict about swearing"
    And I press "Continue"
    And I press "Back"
    Then "Yes, keep it clean" is chosen
    And 'Everything, "damn" too' is chosen
    When I choose "No, leave chat as it is"
    Then the page says "What family friendly changed goes back to how it was."

  @core @51/no-changes-nothing @51/yes-switches-all-on
  Scenario: No changes nothing, Yes switches the whole lot on, and No after Yes puts it back
    Given setup is at "Chat"
    And on stream, "Chat" is showing
    When I answer "No, leave chat as it is"
    Then setup is at "Music"
    And my settings are:
      | setting           | is  |
      | Swearing          | off |
      | Links             | off |
      | Capitals          | off |
      | Emote spam        | off |
      | Cover swear words | off |
    When I set "How strict about swearing" to 'Everything, "damn" too'
    And I answer "Yes, keep it clean"
    Then "Family friendly" is on
    And "How strict about swearing" is set to 'Everything, "damn" too'
    When Kettle_Kat donates £5.00 on Ko-fi with "damn brilliant"
    Then Kettle_Kat's donation alert plays with "**** brilliant"
    When I answer "No, leave chat as it is"
    Then my settings are:
      | setting           | is  |
      | Family friendly   | off |
      | Swearing          | off |
      | Links             | off |
      | Capitals          | off |
      | Emote spam        | off |
      | Cover swear words | off |

  @screen @51/choice-not-saved
  Scenario: A choice that can't be saved
    Given setup is at "Chat"
    And ShowSteward can't write its settings
    When I press "Continue"
    Then the page says "Not saved: ShowSteward couldn't write to your disk"
    And the page says "It is kept until you close ShowSteward."
    And the page says "A skipped step can be finished later from Studio → Chat filters."
    And I can press "Skip"
    When ShowSteward can write its settings again
    And I press "Try again"
    Then setup is at "Music"
    When I open the Chat filters page
    Then "Family friendly" is on

  @screen @51/background-service-away
  Scenario: What I picked waits for the background service
    Given setup is at "Chat"
    When I choose 'Everything, "damn" too' for "How strict about swearing"
    And ShowSteward doesn't answer the page
    Then the page says "Waiting for ShowSteward's background service. What you picked is kept."
    And I can't press "Continue"
    When ShowSteward answers the page again
    Then 'Everything, "damn" too' is chosen
    And I can press "Continue"

  @screen @51/finish-page-line
  Scenario: The last page of setup says what is still to come
    Given I am not signed in to Twitch
    And "Family friendly" is on
    And "How strict about swearing" is set to "Strong and everyday"
    When setup is at "Finish"
    Then "Chat" says "Family friendly · Twitch is not connected. ShowSteward does this as soon as it is."
    When I sign in to Twitch as "comedymonkey"
    And 1 second passes
    Then "Chat" says "Family friendly · strong and everyday swearing is kept out"

  @core @51/nobody-sent-back
  Scenario Outline: Nobody is sent back for a question that is new
    Given <how far I was> in a version without the question
    When I start the version of ShowSteward that asks it
    Then <where setup is>

    Examples:
      | how far I was                      | where setup is          |
      | I finished setup                   | setup isn't open        |
      | I had got to "Donations" in setup  | setup is at "Donations" |

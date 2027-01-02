Feature: Connecting Twitch in setup

  @screen @45/asked-for-and-code @setup/code-to-type-on-twitch @setup/copy-the-code @setup/new-code
  Scenario: I see what I am agreeing to, and get a code to type on Twitch
    Given I have just installed ShowSteward
    When I come to "Connect your Twitch channel" in setup
    Then the page says:
      | words                  |
      | Read chat and events   |
      | Send chat as you       |
      | Moderate               |
      | Manage ads and raids   |
      | Channel point rewards  |
      | Run the show           |
    And I can press "Connect Twitch"
    When I press "Connect with the basics only"
    Then "twitch.tv/activate" opens in my browser
    And setup shows a Twitch code
    And the page says "The code lasts 30 minutes."
    And I can press "Open Twitch"
    And I can't press "Continue"
    When I press "Copy the code"
    Then I am told "Code copied"
    And I have copied the code
    When I press "Get a new code"
    Then I am told "New code ready"
    And setup shows another Twitch code
    And Twitch is asked for "chat, alerts and who is in chat only"

  @screen @setup/code-time-counts-down @setup/sign-in-not-working @setup/stuck-code-page-back
  Scenario: The code runs down, and I can look for help without losing it
    Given Twitch's codes last 6 minutes
    And setup shows a Twitch code
    When 1 minute passes
    Then the page says "The code lasts 5 minutes."
    When 270 seconds pass
    Then the page says "The code lasts less than a minute."
    When I press "Something not working?"
    Then the page says "The Twitch sign-in has not finished yet"
    And I can press:
      | button         |
      | Try again      |
      | Skip this step |
      | Back           |
    When I press "Back"
    Then setup shows the same Twitch code

  @screen @setup/leaving-gives-up-the-code
  Scenario Outline: Leaving the code page gives up the code
    Given setup shows a Twitch code
    When I press "<button>"
    Then ShowSteward stops waiting for the code

    Examples:
      | button         |
      | Back           |
      | Skip this step |

  @core @setup/given-up-code-no-use
  Scenario: A code I gave up no longer signs anybody in
    Given I am not signed in to Twitch
    When I ask for a Twitch code
    And I leave the Twitch step
    And "Rookwood" approves the code on Twitch
    Then I am not signed in to Twitch

  @screen @45/approved-or-other-account @setup/ready-says-what-i-allowed
  Scenario Outline: The page knows when I have approved the code, and says what is ready
    Given I am not signed in to Twitch
    And my channel <is> an Affiliate
    And my channel has 4812 followers
    And setup is at "Connect your Twitch channel"
    When I press "<button>"
    And I approve the code on Twitch
    Then the page says:
      | words             |
      | You are signed in |
      | MyChannel         |
      | <channel>         |
      | <ready>           |
    And I can press "Continue"

    Examples:
      | is    | button                       | channel                     | ready                                                                                                    |
      | is    | Connect Twitch               | 4,812 followers · Affiliate | Chat, alerts and moderation are ready. Channel point rewards are available because you are an Affiliate. |
      | isn't | Connect with the basics only | 4,812 followers             | Chat and alerts are ready. ShowSteward asks for the rest when you first use it.                          |

  @core @setup/what-twitch-is-asked-for
  Scenario Outline: Twitch is only asked for what I chose
    Given I am not signed in to Twitch
    When I press "<button>"
    Then Twitch is asked for "<asked>"

    Examples:
      | button                       | asked                                |
      | Connect Twitch               | everything ShowSteward can use       |
      | Connect with the basics only | chat, alerts and who is in chat only |

  @core @setup/first-account-stays @setup/other-account-approved
  Scenario: My account stays until another one is approved
    Given I am signed in to Twitch as "comedymonkey"
    When I press "Sign in with a different one"
    And I leave the Twitch step
    Then I am signed in to Twitch as "comedymonkey"
    When I press "Sign in with a different one"
    And "second_monkey" approves the code on Twitch
    Then I am signed in to Twitch as "second_monkey"
    And the sign-in of "comedymonkey" is no longer used

  @screen @45/sign-in-fails
  Scenario Outline: Setup says what went wrong
    Given Twitch's codes last 6 minutes
    And setup shows a Twitch code
    When the sign-in fails, as "<happens>"
    Then the page says:
      | words     |
      | <heading> |
      | <words>   |
    And I can press:
      | button         |
      | Try again      |
      | Skip this step |
      | Show details   |

    Examples:
      | happens                     | heading                           | words                                                                             |
      | Twitch can't be reached     | We could not reach Twitch         | ShowSteward could not reach Twitch. Check your internet connection and try again. |
      | I refuse the code on Twitch | The Twitch sign-in did not finish | The request was declined on Twitch, so nothing was connected.                     |
      | the code runs out           | The Twitch sign-in did not finish | The code ran out before it was approved. Start again to get a new one.            |

  @screen @setup/copy-sign-in-details @setup/failed-sign-in-tried-again
  Scenario: I copy what went wrong, and trying again asks for the same as before
    Given I am not signed in to Twitch
    And Twitch can't be reached
    And setup is at "Connect your Twitch channel"
    When I press "Connect with the basics only"
    Then the page says "We could not reach Twitch"
    When I press "Show details"
    And I press "Copy details"
    Then I am told "Details copied"
    And what I copied has no code or key in it
    When Twitch answers again
    And I press "Try again"
    Then Twitch is asked for "chat, alerts and who is in chat only"
    And setup shows a Twitch code

  @screen @45/no-twitch-in-copy @setup/carry-on-without-twitch
  Scenario: A copy that can't sign in to Twitch
    Given this copy of ShowSteward was made without a Twitch sign-in
    When I come to "Connect your Twitch channel" in setup
    Then the page says "This copy of ShowSteward can't sign in to Twitch"
    When I press "Continue without Twitch"
    Then setup is at "Connect OBS"
    And the Twitch step isn't done

  @by-hand @to-build @setup/real-twitch-code
  Scenario: The code works on the real Twitch
    Given setup shows a Twitch code
    When I type the code on Twitch's own page and approve it
    Then setup shows my real channel's name within a few seconds

Feature: The pre-show check says whether I am ready

  Rule: On the dashboard

    @screen @53/check-everything @show/check-before-the-first-time @show/bar-moves-with-my-voice @show/ready-is-one-line
    Scenario: My first check, with my voice as the last of it
      Given I have the show "Friday"
      And everything the pre-show check looks at is fine
      And my microphone picks up "nothing"
      When I open the dashboard
      Then the Running order panel says:
        | words                                                                           |
        | Ready to check?                                                                 |
        | Looks at OBS, your microphone, Twitch, alerts and music. Takes about 5 seconds. |
      When I press "Check everything"
      Then the Running order panel says "Say something"
      When my microphone picks up "my voice"
      Then the bar moves with my voice
      And the Running order panel says:
        | words         |
        | You are ready |
        | Details       |

    @screen @show/worst-first
    Scenario: What needs fixing comes first, and what is fine is one row
      Given I have the show "Friday"
      And my title on my last stream was "Nether tonight"
      And everything the pre-show check looks at is fine
      And I am on the dashboard
      When I press "Check everything"
      Then the Running order panel says "You are ready"
      When the source "Mic/Aux" is muted in OBS
      And I change my title to "Nether tonight"
      And I press "Check again"
      Then the Running order panel says:
        | words                  |
        | Not ready yet          |
        | 1 to fix, 1 to look at |
      And the pre-show check says, in this order:
        | line                               | colour |
        | Your microphone is muted in OBS    | red    |
        | The title is the same as last time | amber  |
      And one row says how many others are fine
      When I open that row
      Then the pre-show check says "OBS is connected"

    @screen @show/keyboard-goes-on-after-unmute
    Scenario: The keyboard isn't lost when Unmute goes
      Given I have the show "Friday"
      And everything the pre-show check looks at is fine
      And the source "Mic/Aux" is muted in OBS
      When I open the dashboard
      And I press "Check everything"
      And I go to "Unmute" with the keyboard
      And I press the key "Enter"
      Then the source "Mic/Aux" isn't muted in OBS
      And the keyboard is on "Check again"

    @screen @show/nothing-left-to-check
    Scenario: With nothing to look at, or only music and I have none, the panel says so
      Given I have the show "Friday"
      And I have no music of my own
      And the starter music is switched off
      And the pre-show check looks at "nothing"
      When I open the dashboard
      Then the Running order panel says:
        | words                                         |
        | Nothing to check                              |
        | Choose what the check looks at in the Studio. |
      And I can press "Choose in the Studio"
      When "Music" is set to "on" in another window
      And I press "Check everything"
      Then the Running order panel says "Nothing to check"
      And I can press "Choose in the Studio"

  Rule: Running it

    @core @53/stop-the-check @show/check-only-the-one-left @show/done-as-soon-as-heard @show/muted-while-it-listens
    Scenario: I stop it, check only what was left, and it is done as soon as it has heard me
      Given everything the pre-show check looks at is fine
      And my microphone picks up "nothing"
      When I start the pre-show check
      And I press "Stop"
      Then the pre-show check says:
        | line                    | why                   | button   |
        | Microphone: not checked | You stopped the check | Check it |
      And the pre-show check doesn't say "You are ready"
      When I press "Check it"
      And 1 second passes
      And my microphone picks up "my voice"
      Then the pre-show check says "Your microphone works"
      And the pre-show check says "You are ready"
      When my microphone picks up "nothing"
      And I start the pre-show check
      And the source "Mic/Aux" is muted in OBS
      Then the pre-show check says "Your microphone is muted in OBS"

    @core @show/one-thing-does-not-answer
    Scenario: Something that doesn't answer never holds up the rest
      Given everything the pre-show check looks at is fine
      And Twitch doesn't answer
      When I run the pre-show check
      Then the pre-show check says:
        | line                          | why                        | button    |
        | Title and category: no answer | It took too long to answer | Try again |
        | OBS is connected              |                            |           |
        | Your microphone works         | Mic/Aux. OBS hears you.    |           |
      And no other line is still waiting

  Rule: Afterwards it stays true

    @core @53/muted-microphone @53/ready-then-changes @show/check-changes-nothing
    Scenario: It changes nothing by itself, and what breaks or is put right afterwards is said at once
      Given everything the pre-show check looks at is fine
      And the source "Mic/Aux" is muted in OBS
      And the source "ShowSteward Overlay" is hidden in the scene "Chat"
      When I run the pre-show check
      Then the pre-show check says:
        | line                            | why                              | colour | button |
        | Your microphone is muted in OBS | Mic/Aux. Viewers won't hear you. | red    | Unmute |
      And nothing changes in OBS
      And nothing is sent to Twitch
      When I press "Unmute"
      Then the source "Mic/Aux" isn't muted in OBS
      And the pre-show check says "Your microphone works"
      When the source "ShowSteward Overlay" isn't hidden in the scene "Chat"
      And I run the pre-show check
      Then the pre-show check says "You are ready"
      When the source "Mic/Aux" is muted in OBS
      And 2 seconds pass
      Then the pre-show check says "Your microphone is muted in OBS"
      And the pre-show check doesn't say "You are ready"

    @core @show/check-is-old-after-half-an-hour
    Scenario: A check is good for half an hour
      Given everything the pre-show check looks at is fine
      When I run the pre-show check
      And 29 minutes pass
      Then the pre-show check says "You are ready"
      When 1 minute passes
      Then the pre-show check asks to be done again
      When I run the pre-show check
      And ShowSteward restarts
      Then the pre-show check asks to be done again

  Rule: Starting the show with it

    @core @53/start-show-after-check
    Scenario: What was heard less than 5 minutes ago counts when I start the show
      Given everything the pre-show check looks at is fine
      And my show "Friday" has the parts:
        | part          | scene         |
        | Starting soon | Starting soon |
        | Ending        | Ending        |
      When I run the pre-show check
      Then the pre-show check says "You are ready"
      When my microphone picks up "nothing"
      And 4 minutes pass
      And I press "Start show"
      Then Activity says 'The show "Friday" started.'
      When I press "End show"
      And I answer "End show"
      And 2 minutes pass
      And I press "Start show"
      Then the pre-show check is listening to my microphone
      And no show is running

    @core @show/heard-before-obs-closed-does-not-count
    Scenario: What was heard before OBS closed doesn't count
      Given everything the pre-show check looks at is fine
      And I have the show "Friday"
      When I run the pre-show check
      And my microphone picks up "nothing"
      And OBS closes
      And OBS opens
      And I press "Start show"
      Then the pre-show check is listening to my microphone
      And no show is running

  Rule: What it looks at

    @core @53/what-it-checks @show/switch-counts-at-once
    Scenario: What I switch off is left out at once, and in the next check
      Given OBS is connected
      And Ko-fi is connected
      And my title is the same as on my last stream
      When I run the pre-show check
      Then the pre-show check says "Ko-fi is connected"
      And the pre-show check says "The title is the same as last time"
      When I turn off "Donations"
      And I turn off "Title and category"
      Then the pre-show check doesn't say "Ko-fi is connected"
      And the pre-show check doesn't say "The title is the same as last time"
      When I run the pre-show check
      Then the pre-show check says "OBS is connected"
      And the pre-show check doesn't say "Ko-fi is connected"

    @screen @show/card-says-what-it-looks-at @53/background-service-away
    Scenario: The Studio says what it looks at, and waits for the background service
      Given my reminders are:
        | reminder     |
        | Feed the cat |
        | Water        |
      When I open the Running order page
      Then "Pre-show check" says "OBS and your scenes, the microphone, title and category, alerts and overlay, music, donations, and 2 reminders."
      When I open the Pre-show check page
      And I turn off everything it can look at
      And I open the Running order page
      Then "Pre-show check" says "2 reminders."
      When I open the Pre-show check page
      And I press "Remove" on "Feed the cat"
      And I press "Remove" on "Water"
      And I open the Running order page
      Then "Pre-show check" says "Nothing: everything it can look at is switched off."
      When ShowSteward doesn't answer the page
      And I open the Pre-show check page
      Then the page says "The check's settings show here once ShowSteward's background service is running."
      When ShowSteward answers the page again
      And I turn on "Music"
      Then "Music" is on

    @screen @show/check-waits-for-the-service
    Scenario: On the dashboard the check waits for the background service too
      Given I have the show "Friday"
      When I open the dashboard
      And ShowSteward doesn't answer the page
      Then the Running order panel says "Waiting for ShowSteward's background service"
      And I can't press "Check everything"
      When ShowSteward answers the page again
      Then I can press "Check everything"

Feature: Telling me when something is wrong while I am live

  Rule: My microphone

    @core @56/silent-mic-and-back
    Scenario: I am told when my microphone has gone silent, and when it is back
      Given I have been live for 10 minutes
      When OBS hears nothing from "Mic/Aux" for 119 seconds
      And OBS hears "Mic/Aux"
      Then I am told nothing
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      Then I am told "Your microphone has gone silent"
      And I am told 'OBS has heard nothing from "Mic/Aux" for 2 minutes. Is it switched off, or unplugged?'
      When OBS hears "Mic/Aux"
      And 4 seconds pass
      Then I am told "We can hear you again"
      When 1 second passes
      Then the dashboard doesn't say "We can hear you again"

    @core @show/being-quiet-for-30-minutes
    Scenario: I'm being quiet stops it for 30 minutes, even after a restart
      Given I have been live for 10 minutes
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      Then I am told "Your microphone has gone silent"
      When I press "I'm being quiet"
      And 10 minutes pass
      And ShowSteward restarts
      And 20 minutes pass
      Then I am told nothing
      When 2 minutes pass
      Then I am told "Your microphone has gone silent"

    @core @show/no-silent-warning-now
    Scenario: Silence off stream, on a waiting scene or during the ads isn't counted
      Given I am not live
      And my waiting scenes are "BRB"
      When OBS hears nothing from "Mic/Aux" for 5 minutes
      Then I am told nothing
      When my stream starts
      And I switch to the scene "BRB"
      And 5 minutes pass
      Then I am told nothing
      When I switch to the scene "Gameplay"
      And 60 seconds pass
      And an ad break of 180 seconds starts
      And 3 minutes pass
      And 110 seconds pass
      Then I am told nothing
      When 10 seconds pass
      Then I am told "Your microphone has gone silent"

    @screen @show/silent-microphone-buttons
    Scenario: What I can do about a silent microphone on the dashboard
      Given I have been live for 10 minutes
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      And I open the dashboard
      And I press "Check it"
      Then the details of the OBS panel are open
      When I press "I'm being quiet"
      Then I am told "No more about the microphone for 30 minutes"
      And the dashboard doesn't say "Your microphone has gone silent"

    @core @show/silent-as-the-stream-starts
    Scenario: In the first 2 minutes of a stream, only the dashboard warns
      Given "Minutes of silence" is set to "1"
      When my stream starts
      And OBS hears nothing from "Mic/Aux" for 90 seconds
      Then the dashboard says "Your microphone has gone silent"
      And Windows tells me nothing
      When 30 seconds pass
      Then Windows tells me "Your microphone has gone silent"

    @core @show/microphone-warning-waits-for-panic
    Scenario: A warning that comes during Panic waits until Panic is off
      Given I have been live for 10 minutes
      And my panic button switches to the scene "Gameplay"
      When I set off panic
      And OBS hears nothing from "Mic/Aux" for 3 minutes
      Then Windows tells me nothing
      When I undo panic
      Then Windows tells me "Your microphone has gone silent"

    @core @show/microphone-cutting-in-and-out
    Scenario: A microphone that comes and goes doesn't nag
      Given I have been live for 10 minutes
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      Then Windows tells me "Your microphone has gone silent"
      When OBS hears "Mic/Aux"
      And 1 minute passes
      And OBS hears nothing from "Mic/Aux" for 2 minutes
      Then the dashboard says "Your microphone has gone silent"
      And Windows has told me 1 time
      When OBS hears "Mic/Aux"
      And 4 minutes pass
      And OBS hears nothing from "Mic/Aux" for 2 minutes
      Then the dashboard says "Your microphone has gone silent"
      And Windows has told me 2 times

    @core @56/obs-warning-off @56/warnings-on-decks
    Scenario: The deck button says how things are, and a warning I switch off goes from it too
      Given I have been live for 10 minutes
      And my phone's deck has the buttons:
        | button   |
        | Warnings |
      When the source "Mic/Aux" is muted in OBS
      Then on my phone, "Warnings" says "Mic muted"
      And on my phone, "Warnings" is "lit"
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      Then on my phone, "Warnings" says "2 problems"
      And on my phone, "Warnings" is "lit"
      When OBS hears "Mic/Aux"
      And I turn off "Your microphone is muted in OBS"
      Then on my phone, "Warnings" says "All good"
      And on my phone, "Warnings" is "plain"
      And the dashboard doesn't say "Your microphone is muted in OBS"
      When I turn on "Your microphone is muted in OBS"
      Then on my phone, "Warnings" says "Mic muted"
      And the dashboard says "Your microphone is muted in OBS"

    @core @show/slow-pc-told-once
    Scenario: A PC that can't keep up is one problem, and pressing it on my deck opens the dashboard
      Given I have been live for 10 minutes
      And my phone's deck has the buttons:
        | button   |
        | Warnings |
      And every ShowSteward window is closed
      When OBS starts dropping frames
      And OBS uses a lot of the processor
      Then Windows tells me "Your PC can't keep up"
      And Windows has told me 1 time
      And on my phone, "Warnings" says "PC behind"
      When I press "Warnings" on my deck
      Then the dashboard opens

    @by-hand @to-build @show/real-warnings
    Scenario: Real warnings, from my microphone to a deck, Windows and my headphones
      Given I am live, "Warnings" is on a real Stream Deck and a Loupedeck, and the voice and the Windows message are on
      When I switch my microphone off for 2 minutes, then on again
      Then the dashboard, the voice and Windows each say it once
      And the dashboard says "We can hear you again"
      When I mute my microphone in OBS
      Then both decks go from "All good" to red with "Mic muted"

  Rule: A waiting scene that is up too long

    @core @56/waiting-scene-too-long
    Scenario: I am told when viewers have waited 10 minutes, and each button does what it says
      Given I am live
      And my waiting scenes are "BRB"
      And the scene on air is "Gameplay"
      When I switch to the scene "BRB"
      And 10 minutes pass
      Then the dashboard says '"BRB" has been up for 10 minutes'
      When I press "5 more minutes"
      Then the dashboard doesn't say '"BRB" has been up for 10 minutes'
      When 5 minutes pass
      Then the dashboard says '"BRB" has been up for 15 minutes'
      When I press "Switch to Gameplay"
      Then the scene on air is "Gameplay"

    @core @show/ads-do-not-count-as-waiting
    Scenario: Ads don't count as waiting, and a scene that is gone isn't offered
      Given I am live
      And my waiting scenes are "BRB"
      And the scene on air is "Gameplay"
      When I switch to the scene "BRB"
      And 9 minutes pass
      And an ad break of 90 seconds starts
      And 140 seconds pass
      Then I am told nothing
      When 10 seconds pass
      Then I am told '"BRB" has been up for 10 minutes'
      And "Switch to Gameplay" is offered
      When the scene "Gameplay" is deleted in OBS
      Then "Switch to Gameplay" isn't offered
      And "5 more minutes" is offered

    @core @show/waiting-as-long-as-planned
    Scenario: A wait my running order plans is no warning before its end
      Given I am live
      And my waiting scenes are "Starting soon"
      And my show "Friday" has the parts:
        | part          | scene         | planned    |
        | Starting soon | Starting soon | 11 minutes |
      And the show is in the part "Starting soon"
      When 10 minutes pass
      Then I am told nothing
      When 1 minute passes
      Then I am told '"Starting soon" has been up for 11 minutes'

    @core @show/panic-is-no-wait
    Scenario: While Panic is on, its scene is never up too long
      Given I am live
      And my waiting scenes are "BRB"
      And my panic button switches to the scene "BRB"
      When I set off panic
      And 11 minutes pass
      Then the dashboard doesn't say '"BRB" has been up for'
      When I undo panic
      And I switch to the scene "BRB"
      And 10 minutes pass
      Then the dashboard says '"BRB" has been up for 10 minutes'

  Rule: Where a warning shows

    @core @show/warnings-and-recap-are-mine-alone
    Scenario: A warning and the recap are for me, and viewers never see them
      Given my overlay is open in OBS
      And I have been live for 10 minutes
      When OBS hears nothing from "Mic/Aux" for 2 minutes
      Then I am told "Your microphone has gone silent"
      And nothing shows on stream
      When I press "Stop Streaming" in OBS
      Then I have 1 recap
      And nothing shows on stream

    @screen @56/four-warnings-one-row-each
    Scenario: With four warnings, the two most urgent are first and the rest are one press away
      Given I have been live for 10 minutes
      And the source "Mic/Aux" is muted in OBS
      And OBS starts dropping frames
      And "BRB" is up too long after "Gameplay"
      And my next ad is 1 minute away
      When the dashboard is 1366 by 768
      Then the dashboard's warnings are:
        | warning                          | colour | buttons                            |
        | Your microphone is muted in OBS  | red    | Unmute                             |
        | "BRB" has been up for 11 minutes | amber  | 5 more minutes, Switch to Gameplay |
      And the dashboard's warnings are at most 100 pixels tall
      And the dashboard says "1 problem"
      When I press "Show 2 more: OBS is skipping frames while drawing (10.0% in the last minute), An ad starts in 1 minute"
      Then the dashboard's warnings are:
        | warning                                                    | colour | buttons                            |
        | Your microphone is muted in OBS                            | red    | Unmute                             |
        | "BRB" has been up for 11 minutes                           | amber  | 5 more minutes, Switch to Gameplay |
        | OBS is skipping frames while drawing (10.0% in the last minute) | amber  | Details                            |
        | An ad starts in 1 minute                                   |        | Snooze 5 min                       |
      When I press "Show fewer"
      Then the dashboard's warnings are:
        | warning                          | colour | buttons                            |
        | Your microphone is muted in OBS  | red    | Unmute                             |
        | "BRB" has been up for 11 minutes | amber  | 5 more minutes, Switch to Gameplay |

    @screen @56/warnings-in-compact
    Scenario: The compact strip shows the most important one, in its first row or in its own
      Given I have been live for 10 minutes
      And the source "Mic/Aux" is muted in OBS
      And "BRB" is up too long after "Gameplay"
      And 6 people have chatted
      When I open the compact strip
      Then "Mic muted" is in view
      And I can press "Unmute"
      And 3 whole lines of chat are in view, and nothing scrolls
      When I point at "Mic muted"
      Then the page says:
        | words                               |
        | Your microphone is muted in OBS     |
        | And 1 more in the full dashboard.   |
      When I make the compact strip taller
      Then "Unmute" is in view
      And the warning has its own row under the first, with "and 1 more"

  Rule: Windows messages and the voice

    @core @show/windows-message-goes-with-the-problem
    Scenario: The Windows message goes when the problem does, and the voice is never on another device
      Given I have been live for 10 minutes
      And "A voice in your headphones" is on
      And "Listen sound device" is set to "none"
      When the source "Mic/Aux" is muted in OBS
      Then Windows tells me "Your microphone is muted in OBS"
      And no sound plays on any device
      When the source "Mic/Aux" isn't muted in OBS
      Then the message is gone from Windows' notification centre

    @by-hand @to-build @56/show-me-one @56/voice-in-headphones
    Scenario: A real Windows message over a game, and a voice only I hear
      Given a game is in full screen, OBS is recording, and my headphones are the Listen sound device
      When I press "Show me one" on the Warnings page
      Then a Windows message comes with a sound, on top of the game
      When I turn on "A voice in your headphones" and press "Hear it"
      Then I hear the voice in my headphones, and the recording has none of it
      When I turn on Windows' Do not disturb and press "Show me one"
      Then nothing shows

  Rule: Trying it in a rehearsal

    @core @56/rehearsal-mic-silent
    Scenario: Mic silent shows the warning for a minute, whatever the room sounds like
      Given OBS hears "Mic/Aux"
      When I start a rehearsal
      And I press "Mic silent" in the Rehearsal bar
      And 59 seconds pass
      Then I am told "Your microphone has gone silent"
      When 1 second passes
      Then I am told "We can hear you again"
      When I turn off "Your microphone is silent"
      And I press "Mic silent" in the Rehearsal bar
      Then I am told "The microphone warning is switched off on the Warnings page."
